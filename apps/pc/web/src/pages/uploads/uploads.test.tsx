import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { App as AntdApp } from 'antd'
import Uploads from './index'

function renderUploads() {
  return render(
    <AntdApp>
      <MemoryRouter initialEntries={['/uploads']}>
        <Routes>
          <Route path="/uploads" element={<Uploads />} />
          <Route path="/library" element={<div data-testid="library.stub">资源页</div>} />
        </Routes>
      </MemoryRouter>
    </AntdApp>,
  )
}

async function settle() {
  await act(async () => {
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(600)
  })
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('上传中心', () => {
  it('展示全部导入任务、进度与取消入口，并可返回资源页', async () => {
    vi.useFakeTimers()
    const cancelImport = vi.fn(async () => ({ ok: true }))
    const importTasks = vi.fn(async () => [
      {
        id: 't1',
        phase: 'copying',
        totalBytes: 10,
        copiedBytes: 1,
        files: [{ source: 'D:/a.mkv', name: 'a.mkv', status: 'copying', bytes: 10, copied: 1, relativePath: null, reason: null }],
        scanned: 0,
        error: null,
      },
      { id: 't2', phase: 'done', totalBytes: 5, copiedBytes: 5, files: [], scanned: 1, error: null },
    ])
    vi.stubGlobal('keeper', { file: { pickFolder: async () => null }, library: { importTasks, cancelImport } })
    renderUploads()
    await settle()

    expect(screen.getByTestId('page.uploads')).toBeInTheDocument()
    expect(screen.getByTestId('uploads.imports-list')).toHaveTextContent('复制中 · 10%')
    expect(screen.getByTestId('uploads.imports-list')).toHaveTextContent('a.mkv · copying')
    expect(screen.getByTestId('uploads.imports-list')).toHaveTextContent('完成 · 100%')

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await act(async () => {
      await Promise.resolve()
    })
    expect(cancelImport).toHaveBeenCalledWith('t1')

    fireEvent.click(screen.getByTestId('uploads.back'))
    expect(screen.getByTestId('library.stub')).toBeInTheDocument()
  })

  it('没有任务时显示空态', async () => {
    vi.useFakeTimers()
    const importTasks = vi.fn(async () => [])
    vi.stubGlobal('keeper', { file: { pickFolder: async () => null }, library: { importTasks } })
    renderUploads()
    await settle()
    expect(screen.getByTestId('uploads.empty')).toHaveTextContent('暂无上传任务')
  })

  it('重封装中显示实时进度、当前文件与「当前重封装中」文案', async () => {
    vi.useFakeTimers()
    const importTasks = vi.fn(async () => [
      {
        id: 't3',
        phase: 'repackaging',
        totalBytes: 100,
        copiedBytes: 100,
        files: [
          {
            source: 'D:/a.mp4',
            name: 'E07.mp4',
            status: 'done',
            bytes: 100,
            copied: 100,
            relativePath: 'media/video/E07.mp4',
            reason: null,
          },
        ],
        scanned: 1,
        error: null,
        repackPercent: 45,
        repackDone: 0,
        repackTotal: 1,
        repackPath: 'media/video/E07.mp4',
      },
    ])
    vi.stubGlobal('keeper', { file: { pickFolder: async () => null }, library: { importTasks } })
    renderUploads()
    await settle()

    const list = screen.getByTestId('uploads.imports-list')
    expect(list).toHaveTextContent('重封装中 · 45%')
    expect(list).toHaveTextContent('（0/1 个） · E07.mp4')
    expect(screen.getByText(/当前重封装中 1 个 · 45%/)).toBeInTheDocument()
  })
})
