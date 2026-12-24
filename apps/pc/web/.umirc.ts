import { defineConfig } from '@umijs/max'

export default defineConfig({
  title: '守藏',
  history: { type: 'hash' },
  hash: true,
  publicPath: process.env.NODE_ENV === 'production' ? './' : '/',
  mfsu: false,
  routes: [
    { path: '/', redirect: '/overview' },
    {
      path: '/',
      component: '@/guards/guard',
      routes: [
        { path: '/login', component: '@/pages/login' },
        { path: '/onboarding', component: '@/pages/onboarding' },
        {
          path: '/',
          component: '@/layouts/app-shell',
          routes: [
            { path: '/overview', component: '@/pages/overview' },
            { path: '/library', component: '@/pages/library' },
            { path: '/crawler', component: '@/pages/crawler' },
            { path: '/sync', component: '@/pages/sync' },
            { path: '/recipes', component: '@/pages/recipes' },
          ],
        },
        { path: '*', component: '@/pages/not-found' },
      ],
    },
  ],
  proxy: {
    '/api': { target: 'http://127.0.0.1:7311', changeOrigin: false },
    '/sync': { target: 'http://127.0.0.1:7311', changeOrigin: false },
  },
})
