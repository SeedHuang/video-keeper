import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureDatabases } from '../src/main/db/migrate.ts'
import {
  addCredit,
  computePersonId,
  getIpCredits,
  getPersonDetail,
  listPeople,
  removeCredit,
} from '../src/main/library/people.ts'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'keeper-people-'))
  ensureDatabases(root)
  const db = new DatabaseSync(join(root, 'library.db'))
  db.prepare("INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip-1','movie',NULL,'沙丘',2021,'',10)").run()
  db.prepare("INSERT INTO library_ip (id, kind, content_type, title, year, shard, updated_at) VALUES ('ip-2','episode',NULL,'沙丘 第二集',2024,'',20)").run()
  return { db, close: () => db.close() }
}

test('TC-B3-17 人物维度：演员/导演/角色/作者/歌手可写入并按人查询', () => {
  const { db, close } = setup()
  try {
    const now = 1000
    assert.equal(addCredit(db, { ipId: 'ip-1', name: '提莫西', role: 'actor' }, now).ok, true)
    assert.equal(addCredit(db, { ipId: 'ip-1', name: '维伦纽瓦', role: 'director' }, now).ok, true)
    assert.equal(addCredit(db, { ipId: 'ip-1', name: '保罗', role: 'character' }, now).ok, true)
    assert.equal(addCredit(db, { ipId: 'ip-1', name: '弗兰克', role: 'author' }, now).ok, true)
    assert.equal(addCredit(db, { ipId: 'ip-2', name: '提莫西', role: 'actor' }, now).ok, true)
    assert.equal(addCredit(db, { ipId: 'ip-2', name: '汉斯', role: 'voicer' }, now).ok, true)

    assert.equal(
      addCredit(db, { ipId: 'ip-1', name: '提莫西', role: 'actor' }, now).ok,
      true,
      '重复写入幂等',
    )
    assert.equal(addCredit(db, { ipId: 'ip-1', name: '', role: 'actor' }, now).ok, false)
    assert.equal(addCredit(db, { ipId: 'ip-1', name: '某人', role: 'alien' }, now).ok, false)
    assert.equal(addCredit(db, { ipId: 'ip-x', name: '某人', role: 'actor' }, now).ok, false)

    const all = listPeople(db, {})
    assert.equal(all.total, 5, '同名演员跨作品合成一个人，角色与真人分开')
    const actor = listPeople(db, { role: 'actor' })
    assert.equal(actor.total, 1)
    assert.equal(actor.items[0].name, '提莫西')
    assert.equal(actor.items[0].work_count, 2, '作品数按关系算')
    assert.equal(actor.roleCounts.actor, 1)
    assert.equal(actor.roleCounts.all, 5)

    const byName = listPeople(db, { keyword: '维伦' })
    assert.equal(byName.total, 1)
    assert.equal(byName.items[0].name, '维伦纽瓦')

    const credits = getIpCredits(db, 'ip-1')
    assert.deepEqual(
      credits.map((c) => c.role).sort(),
      ['actor', 'author', 'character', 'director'],
    )

    const detail = getPersonDetail(db, computePersonId('提莫西', false))
    assert.equal(detail.person?.name, '提莫西')
    assert.equal(detail.works.length, 2)
    assert.equal(detail.works.every((w) => w.roles.includes('actor')), true)
    assert.equal(getPersonDetail(db, 'per_missing').person, null)

    assert.equal(removeCredit(db, 'ip-2', computePersonId('提莫西', false), 'actor'), true)
    assert.equal(listPeople(db, { role: 'actor' }).items[0].work_count, 1)
    assert.equal(removeCredit(db, 'ip-2', computePersonId('提莫西', false), 'actor'), false)
  } finally {
    close()
  }
})

test('TC-B3-17c 人物作品数与作品列表只算可播放 IP，不含 tvseries / season 容器', () => {
  const { db, close } = setup()
  try {
    db.prepare("INSERT INTO library_ip (id, kind, content_type, title, shard, updated_at) VALUES ('ip-series','tvseries',NULL,'九门','',30)").run()
    db.prepare("INSERT INTO library_ip (id, kind, content_type, title, season, shard, updated_at) VALUES ('ip-season','season',NULL,'九门',1,'',40)").run()
    db.prepare("INSERT INTO library_ip (id, kind, content_type, title, season, episode, shard, updated_at) VALUES ('ip-ep','episode',NULL,'九门',1,1,'',50)").run()
    addCredit(db, { ipId: 'ip-series', name: '张三', role: 'actor' }, 1)
    addCredit(db, { ipId: 'ip-season', name: '张三', role: 'actor' }, 1)
    addCredit(db, { ipId: 'ip-ep', name: '张三', role: 'actor' }, 1)

    const actor = listPeople(db, { role: 'actor' })
    assert.equal(actor.total, 1)
    assert.equal(actor.items[0].work_count, 1, '同一演员只算可播放叶子 IP，且不重复计入容器')
    assert.equal(actor.roleCounts.actor, 1)
    assert.equal(actor.roleCounts.all, 1)

    const detail = getPersonDetail(db, computePersonId('张三', false))
    assert.equal(detail.works.length, 1)
    assert.equal(detail.works[0].id, 'ip-ep')
    assert.equal(detail.works[0].title, '九门 第一季 第一集')
  } finally {
    close()
  }
})

test('TC-B3-17b 同名的角色与真人分成两条，不会并成一个人', () => {
  const { db, close } = setup()
  try {
    addCredit(db, { ipId: 'ip-1', name: '沙丘', role: 'character' }, 1)
    addCredit(db, { ipId: 'ip-1', name: '沙丘', role: 'actor' }, 1)
    const all = listPeople(db, {})
    assert.equal(all.total, 2)
    assert.deepEqual(
      all.items.map((row) => row.is_character).sort(),
      [0, 1],
    )
  } finally {
    close()
  }
})
