import Link from 'next/link';

export default async function AgreementPage() {
  const origin = process.env.JAVA_API_ORIGIN ?? 'http://127.0.0.1:8080';
  const info = await fetch(origin + '/api/visitor', {cache: 'no-store', signal: AbortSignal.timeout(4000)})
    .then(r => r.ok ? r.json() : null).catch(() => null);
  return <main className="community-page terms-page">
    <Link href="/mine/">返回 NeoCraft</Link>
    <h1>用户协议</h1>
    <p>注册账号或使用 Neo 的 AI 服务 需要同意本协议和隐私政策。请妥善保管账号，只发布有权分享的内容，尊重他人隐私和知识产权。管理员可按社区规则处理违规内容和账号。</p>
    <p>Neo提供站内导览和 AI 回复，回答可能有误。账号每日额度由用户组决定，按输入和输出 Token 计量，北京时间零点重置。</p>
    <h2 id="privacy">隐私政策</h2>
    <p>无需登录即可浏览。访客首次使用 AI 时确认授权，匿名 Cookie 用于记录授权和计算每日用量，有效期 30 天。访客与账号各自计量，额度可由管理员调整。访客对话和简报保存在当前标签页的会话中，服务端临时行程和探索状态两小时后过期。访客对话不写入账号历史。</p>
    <p>我们保存账号、加密哈希后的密码、协议版本与同意时间。昵称、头像和简介用于展示，联系方式、生日和地址不在个人主页公开。具备用户管理权限的人员可以查看资料。</p>
    <p>对话会将脱敏后的近期消息、相关公开贴文片段及选文交给{info?.provider || '本站配置的模型服务'}处理。请勿发送凭据、证件或联系方式。本站暂存阅读顺序和推荐结果，长期兴趣记忆需另行开启。登录后的对话与引用按账号同步，保留至主动删除。贴文浏览历史保留最近 30 天，可在引用面板清空。每次最多引用 10 篇公开贴文，逐篇提取相关片段，追问时按需读取。旅游规划可向查询服务提供城市、日期和人数等必要信息。登录后的旅行简报独立保留至你在「我的 Neo」中删除，删除对话不会删除简报。</p>
    <p>登录且统计启用时记录页面访问、地图操作、设备类别、推断地区及 AI 结果。授权管理员可按账号查看脱敏对话。明细保留 30 天，按日汇总继续保留。模型用量按日保留 90 天。</p>
    <p>如需处理账号或个人数据，请联系{info?.controller || '站点管理员'}{info?.contact && ' · ' + info.contact}。</p>
  </main>;
}
