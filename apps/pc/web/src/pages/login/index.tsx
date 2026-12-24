// src/pages/login/index.tsx
export default function Login() {
  return (
    <div data-testid="page.login">
      <input data-testid="login.username" />
      <input data-testid="login.password" type="password" />
      <button data-testid="login.submit">登录</button>
    </div>
  )
}
