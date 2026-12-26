import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const user = 'andy35p';
const query = `query Profile($user:String!, $after:String) {
  user(login:$user) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { weekday date contributionCount contributionLevel } }
      }
    }
    repositories(first:100, after:$after, ownerAffiliations:[OWNER], privacy:PUBLIC, isFork:false) {
      nodes { name languages(first:100, orderBy:{field:SIZE,direction:DESC}) {
        edges { size node { name } }
      } }
      pageInfo { hasNextPage endCursor }
    }
  }
}`;

async function readProfile() {
  const languages = new Map();
  let after = null, calendar;
  do {
    const res = await fetch('https://api.github.com/graphql', {
      method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + process.env.GH_TOKEN },
      body: JSON.stringify({query, variables:{user, after}})
    });
    if (!res.ok) throw Error('GitHub GraphQL: ' + res.status);
    const { data, errors } = await res.json();
    if (errors) throw Error(errors.map(e => e.message).join(', '));
    calendar = data.user.contributionsCollection.contributionCalendar;
    const { nodes, pageInfo } = data.user.repositories;
    for (const repo of nodes) {
      if (repo.name === user) continue;
      for (const {node, size} of repo.languages.edges)
        languages.set(node.name, (languages.get(node.name) || 0) + size);
    }
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  } while (after);
  return {calendar, languages};
}

const xml = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const fmt = n => Number(n.toFixed(2));
const mint = '#64f2cf', gold = '#ffb567';
const colors = [mint, '#75abff', gold, '#bc9bff', '#819bad'];
const levels = {NONE:0, FIRST_QUARTILE:1, SECOND_QUARTILE:2, THIRD_QUARTILE:3, FOURTH_QUARTILE:4};

export function draw({calendar, languages}) {
  const {weeks, totalContributions} = calendar;
  const days = weeks.flatMap((week, x) => week.contributionDays.map(d => ({...d, x, y:d.weekday})));
  if (!days.length) throw Error('Missing calendar data');
  const active = days.filter(d => d.contributionCount);
  const step = 1090 / weeks.length;
  const pos = ({x,y}) => [fmt(55+(x+.5)*step), fmt(80+(y+.5)*step)];
  const end = days.at(-1).date;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="362" viewBox="0 0 1200 362" font-family="Arial,sans-serif" fill="#ecf6ff">
  <title>${totalContributions} contributions through ${end} · Public repository languages by bytes</title>
  <style>@media(prefers-reduced-motion:reduce){.motion{display:none}}</style>
  <rect width="1200" height="362" rx="23" fill="#0b1828"/>
  <text x="55" y="52" font-size="25" font-weight="bold">${totalContributions} contributions<tspan fill="#a3bbd1" font-weight="400">  /  ${active.length} active days</tspan></text>
  <text x="1145" y="51" font-size="19" fill="#aec6de" text-anchor="end" font-family="Consolas,monospace">${days[0].date} — ${end}</text>`];

  // Walk from left to right, steering to the next occupied day in each week.
  const path = [{x:-1,y:3}];
  function travel(x,y) {
    let p = path.at(-1);
    while (p.x !== x || p.y !== y) {
      p = p.x !== x ? {x:p.x+1,y:p.y} : {x,y:p.y+Math.sign(y-p.y)};
      path.push(p);
    }
  }
  for (let x=0; x<weeks.length; x++) {
    const targets = active.filter(d => d.x === x);
    const y = path.at(-1).y;
    if (targets.length) {
      if (Math.abs(y-targets.at(-1).y) < Math.abs(y-targets[0].y)) targets.reverse();
      for (const d of targets) travel(x,d.y);
    } else travel(x, Math.round(3+2*Math.sin(x*.53)));
  }
  travel(weeks.length,path.at(-1).y);
  const duration = Math.max(12, path.length*.095);
  const route = 'M'+path.map(p=>pos(p).join(',')).join(' L');
  const size = fmt(step-3.7);
  for (const day of days) {
    const [x,y] = pos(day);
    const square = `x="${fmt(x-size/2)}" y="${fmt(y-size/2)}" width="${size}" height="${size}" rx="3.4"`;
    parts.push(`<rect ${square} fill="#1d3146"/>`);
    if (!day.contributionCount) continue;
    const ink = ['','#256367','#23958a','#32c5ab',mint][levels[day.contributionLevel]] || mint;
    const at = path.findIndex(p=>p.x===day.x && p.y===day.y);
    const t = fmt(.08+.78*at/(path.length-1));
    parts.push(`<rect ${square} fill="${ink}"/><rect class="motion" ${square} fill="#1d3146" opacity="0"><animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;${t-.005};${t};.91;.97;1" dur="${duration}s" repeatCount="indefinite"/></rect>`);
  }
  parts.push('<g class="motion">');
  for(let i=6;i>=0;i--) {
    const lag = .78*i/(path.length-1);
    const start = .08 + lag;
    const finish = .86 + lag;
    parts.push(`<g opacity="0"><animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;${start-.02};${start};${finish};${finish+.02};1" dur="${duration}s" repeatCount="indefinite"/>
    <animateMotion path="${route}" keyPoints="0;0;1;1" keyTimes="0;${start};${finish};1" calcMode="linear" dur="${duration}s" repeatCount="indefinite"/>
    <rect x="-8" y="-8" width="16" height="16" rx="5" fill="${gold}" opacity="${fmt(1-i*.115)}"/>${i?'':'<circle cx="3" cy="-3" r="1.6" fill="#0b1828"/><circle cx="3" cy="3" r="1.6" fill="#0b1828"/>'}</g>`);
  }
  parts.push('</g>');
  const sorted = [...languages].sort((a,b)=>b[1]-a[1]);
  const total = sorted.reduce((n,p)=>n+p[1],0);
  if(sorted.length>5) sorted.push(['Other',sorted.splice(4).reduce((n,p)=>n+p[1],0)]);
  let offset=55;
  for(const [i,[name,bytes]] of sorted.entries()) {
    const w = bytes/total*1090;
    const left = 55+i*1090/sorted.length;
    const pct = bytes/total*100;
    const label = name+' '+(pct<.1?'&lt;0.1':pct.toFixed(1))+'%';
    parts.push(`<rect x="${fmt(offset)}" y="265" width="${fmt(w)}" height="10" fill="${colors[i]}"/>
    <circle cx="${fmt(left+6)}" cy="312" r="6" fill="${colors[i]}"/>
    <text x="${fmt(left+22)}" y="319" font-size="20">${xml(label).replace('&amp;lt;','&lt;')}</text>`);
    offset += w;
  }
  return parts.join('\n')+'\n</svg>\n';
}

if (process.env.GITHUB_ACTIONS === 'true') {
  const svg = draw(await readProfile());
  writeFileSync(join(process.env.RUNNER_TEMP,'activity.svg'), svg);
}
