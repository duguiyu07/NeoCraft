import type {Action,Save,Target} from './model';

type Line = {speaker:string; words:string; button?:string; action?:Action|'dye'|'cut'; portrait?:'vendor'|'teacher'|'artist'};
export function dialogue(id:Target|'reward',s:Save):Line {
  const vendor={speaker:'布商阿伯',portrait:'vendor'} as const;
  const tutor={speaker:'阿蓝师傅',portrait:'teacher'} as const;
  if(id==='artist'||id==='bench')return {speaker:'剪纸师傅 · 阿棠',portrait:'artist',
    words:s.paper.length?'窗上那幅就是你的手艺。去试下一张样图，或把旧作换个颜色，看看能不能少走几步。':
      '窗前缺一幅花，来帮帮忙吧！蔚县剪纸讲究刻和染。先让花瓣透出光来，再给留下的纸面点上颜色。',
    button:'挑战窗花',action:'cut'};
  if(id==='reward')return {...vendor,words:'这花纹像洱海边的浪花！《百艺录》的第一页，就交给你来写。以后想再染布，来摊上取就是了。',button:'见习学徒 · 经验 +100'};
  if(id==='vendor'){
    if(s.stage==='new')return {...vendor,words:'小友，镇上的花布要晒起来啦。能帮我染一方吗？先去旁边的布摊取块白棉布，再去找阿蓝师傅。',button:'接下委托',action:'accept'};
    if(s.stage==='crafted')return {...vendor,words:'好漂亮的蓝白花！瞧，这些留白是你扎线的地方吧？让我把这门手艺记进你的百艺录。',button:'展示花布',action:'complete'};
    return {...vendor,words:s.cotton?'拿好白布。看见门口飘着蓝花布的工坊了吗？阿蓝就在里面。':'摊上的白布是给学徒们留的，去挑一方吧。'};
  }
  if(id==='stall'){
    if(s.stage==='new'||s.stage==='crafted') return {speaker:'布摊',words:'布商阿伯正朝你招手，先听听他要说什么吧。'};
    return s.cotton?{speaker:'布摊',words:'行囊里已有一方白棉布，快去工坊吧。'}:
      {speaker:'布摊',words:'一摞晒得暖洋洋的白棉布。挑一方带去街对面的扎染工坊。',button:'取白棉布',action:'collect'};
  }
  if(!s.cotton)return {...tutor,words:s.stage==='crafted'?'手艺不错！回小镇给布商阿伯看看这方花布吧。':'染布需要一方白棉布。去镇上的布摊，找布商阿伯问问吧。'};
  if(s.stage==='supplied')return id==='teacher'?
    {...tutor,words:'想在布上留一朵白花，就得先用线把那块布扎紧。靛蓝染不进去，解开的时候，花就开了。到右边的染缸试试吧！',button:'记住了',action:'learn'}:
    {speaker:'染缸',words:'染液已经备好。先向阿蓝师傅请教一下扎法吧。'};
  return {...tutor,words:'准备好了吗？先扎结，再浸染，最后拆线。今天想在布上留下什么花？',button:'开始扎染',action:'dye'};
}
