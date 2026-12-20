import {readFileSync} from 'node:fs';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {Itinerary} from './trips';

it('shows the missing evidence alongside a partial itinerary',()=>{
  const trip={params:{},links:[],items:[],notices:['住宿查询 · 查询超时','城际交通自理']};
  const html=renderToStaticMarkup(<Itinerary trip={trip}/>);
  for(const notice of trip.notices)expect(html).toContain(notice);
});

it('renders dated and priced operations from the agent contract with weather and BD09 route links',()=>{
  const fixture=process.env.TEST_NEO_REPLY||'../tests/fixtures/neo-trip.json';
  const {trip}=JSON.parse(readFileSync(fixture,'utf8'));
  const html=renderToStaticMarkup(<Itinerary trip={trip}/>);
  expect(html.match(/class="neo-day"/g)).toHaveLength(3);
  expect(html).toContain('12月24日');
  expect(html).toContain('JD5559');
  expect(html).toContain('MF8470');
  expect(html).toContain('¥ 640');
  expect(html).toContain('2 晚含税总价');
  expect(html).toContain('降水概率');
  expect(html).toContain('https://hk.trip.com/hotels/list?');
  expect(html).toContain('https://api.map.baidu.com/marker?');
  expect(html).toContain('https://api.map.baidu.com/direction?');
  expect(html).not.toContain('费用待核实');
  expect(html.split('AI 生成内容可能不准确，请仔细核对')).toHaveLength(2);
});

it('keeps pre-weather drafts readable and does not price missing data as free',()=>{
  const trip={params:{date:'待定'},links:[],items:[{day:1,start:'09:00',end:'10:00',title:'文化之旅'}]};
  const html=renderToStaticMarkup(<Itinerary trip={trip}/>);
  expect(html).toContain('文化之旅');
  expect(html).not.toMatch(/Invalid Date|免费|undefined|api.map.baidu.com/);
});
