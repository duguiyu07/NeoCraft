import Link from 'next/link';

export default async function AgreementPage() {
  const origin = process.env.JAVA_API_ORIGIN ?? 'http://127.0.0.1:8080';
  const info = await fetch(origin + '/api/visitor', {cache: 'no-store', signal: AbortSignal.timeout(4000)})
    .then(r => r.ok ? r.json() : null).catch(() => null);
  return <main className="community-page terms-page">
    <Link href="/mine/">返回 NeoCraft</Link>
    <h1>用户协议</h1>
    <p>注册或继续使用 NeoCraft 需要同意本协议和隐私政策。请妥善保管账号，只发布有权分享的内容，尊重他人隐私和知识产权。管理员可按社区规则处理违规内容和账号。</p>
    <p>俊达萌提供站内导览和 AI 回复，回答可能有误。账号每日额度由用户组决定，按输入和输出 Token 计量，北京时间零点重置。</p>
    <h2 id="privacy">隐私政策</h2>
    <p>我们保存账号、加密哈希后的密码、协议版本与同意时间。昵称、头像和简介用于展示，联系方式、生日和地址不在个人主页公开。具备用户管理权限的人员可以查看资料。</p>
    <p>对话会将脱敏后的近期消息、相关公开贴文片段及选文交给{info?.provider || '本站配置的模型服务'}处理。请勿发送凭据、证件或联系方式。本站暂存阅读顺序和推荐结果，长期兴趣记忆需另行开启。本机历史可在设置中清空。</p>
    <p>统计启用时记录页面访问、地图操作、设备类别、推断地区及 AI 结果。授权管理员可按账号查看脱敏对话。明细保留 30 天，按日汇总继续保留。模型用量按日保留 90 天。</p>
    <p>如需处理账号或个人数据，请联系{info?.controller || '站点管理员'}{info?.contact && ' · ' + info.contact}。</p>
  </main>;
}
