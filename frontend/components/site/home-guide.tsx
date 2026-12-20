"use client";

import {useMember} from './member-session';
import GuideChat from './guide-chat';

export default function HomeGuide(){
  const {user}=useMember();
  return <div className="community-guide-panel">
    <GuideChat key={user?.id}/>
  </div>;
}
