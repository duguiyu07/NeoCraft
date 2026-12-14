"use client";

import {useState} from 'react';
import {useMember} from './member-session';
import {useAtlas} from './atlas-frame';
import GuideCharacter, {type Cue} from './guide-character';
import GuideChat from './guide-chat';

const modelReady = () => {};

export default function HomeGuide(){
  const {province, worldView, selection}=useAtlas();
  const {user}=useMember();
  const [cue,setCue]=useState<Cue>('idle');
  return <div className="community-guide-panel">
    <GuideChat key={user?.id} onCue={setCue}/>
    <GuideCharacter onReady={modelReady} cue={cue} mapKey={province??(worldView?'world':null)}
      detailKey={selection?selection.kind+':'+selection.id:null}/>
  </div>;
}
