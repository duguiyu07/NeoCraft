export function Agreement() {
  return <div className="signup-agreement">
    <label><input name="agreementAccepted" type="checkbox" required/>我已阅读并同意
      <a href="/agreement/" target="_blank" rel="noreferrer">《用户协议》</a>和
      <a href="/agreement/#privacy" target="_blank" rel="noreferrer">《隐私政策》</a>
    </label>
    <small>包括 AI 对话处理和访问统计。获授权的管理员可按账号查看近 30 天的脱敏对话。</small>
  </div>;
}
