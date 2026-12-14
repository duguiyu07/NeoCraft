"use client";

import {sections, useAccess} from './admin-toolbar';
import ContentManager from './content-manager';
import {MemberAdmin} from './community-admin';
import {GroupAdmin} from './group-admin';
import GuideAdmin from './guide-admin';

export default function AdminHome() {
  const first = sections(useAccess())[0]?.path;
  switch (first) {
    case 'content': return <ContentManager/>;
    case 'members': return <MemberAdmin/>;
    case 'groups': return <GroupAdmin/>;
    case 'operations': return <GuideAdmin/>;
    case 'agent': case 'chats': return <GuideAdmin view={first}/>;
    default: return <main className="guide-admin">当前用户组尚未分配后台功能，请联系管理员。</main>;
  }
}

