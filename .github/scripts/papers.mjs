// Reads a paper sent from Masi. When it arrives: checks it and writes it out so a person can read it.
// When someone who can manage this repository adds the "approved" label: adds it to papers.json and closes the issue.
import fs from "node:fs";import zlib from "node:zlib";import crypto from "node:crypto";import{execFileSync}from"node:child_process";
const ev=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,"utf8")),issue=ev.issue,API=`${process.env.GITHUB_API_URL||"https://api.github.com"}/repos/${process.env.GITHUB_REPOSITORY}`;
const api=async(m,p,body)=>{const r=await fetch(API+p,{method:m,headers:{authorization:`Bearer ${process.env.GITHUB_TOKEN}`,accept:"application/vnd.github+json","content-type":"application/json"},body:body&&JSON.stringify(body)});if(!r.ok&&r.status!==404&&r.status!==422)throw Error(`${m} ${p}: ${r.status}`);return r.status===204?null:r.json()};
const say=t=>api("POST",`/issues/${issue.number}/comments`,{body:t}),names=JSON.parse(fs.readFileSync(new URL("../../subjects.json",import.meta.url),"utf8"));
// the same rules the app uses (paperOk in web/share.js)
function read(t){const m=/MASI-PAPER:([\s\S]*?):END/.exec(t||"");if(!m)return null;const x=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(zlib.inflateRawSync(Buffer.from(m[1].replace(/\s+/g,""),"base64"),{maxOutputLength:1e6})));
  const[v,code,year,part,kind,fm,mins,Q]=Array.isArray(x)?x:[],n=(v,a,b)=>typeof v==="number"&&v>=a&&v<=b,s=(v,m)=>typeof v==="string"&&v.trim()&&v.length<=m;
  if(v!==1||!Object.hasOwn(names,code)||!Number.isInteger(year)||!n(year,2040,2199)||typeof part!=="string"||!/^[a-z]{0,12}$/.test(part)||!s(kind,20)||!n(fm,1,200)||!n(mins,1,600)||!Array.isArray(Q)||!Q.length||Q.length>60||!Q.every(q=>Array.isArray(q)&&n(q[0],1,99)&&n(q[2],1,100)&&n(q[3],0,30)&&s(q[4],120)&&s(q[5],6000)))throw Error("rules");
  const p=[1,code,year,part,kind,fm,mins,Q.map(q=>[q[0],q[1]?1:0,q[2],q[3],q[4],q[5]])];return{p,id:`${code.toLowerCase()}-${year}${part?"-"+part:""}`,h:crypto.createHash("sha256").update(JSON.stringify(p)).digest("hex").slice(0,12)}}
const load=()=>JSON.parse(fs.readFileSync("papers.json","utf8")),git=(...a)=>execFileSync("git",a,{encoding:"utf8"}),idOf=p=>`${p[1].toLowerCase()}-${p[2]}${p[3]?"-"+p[3]:""}`;
// inside a code block nothing is a link, a picture or a mention
const block=t=>{const f="`".repeat(Math.max(3,...[...t.matchAll(/`+/g)].map(x=>x[0].length+1)));return`${f}text\n${t}\n${f}`};
let x;try{x=read(issue.body)}catch{if(ev.action==="edited"||ev.action==="opened"||ev.action==="labeled"){await say("The code in this issue is cut short or changed, so the paper can't be read. Open the paper in Masi, press Share and send it again.");if(ev.action==="labeled")await api("DELETE",`/issues/${issue.number}/labels/approved`)}process.exit(0)}
if(!x)process.exit(0); // an ordinary issue, not a paper
const[,code,year,part,kind,fm,mins,Q]=x.p,title=`${names[code]} (${code}), ${year}${part?" "+part:""} ${kind}`;
if(ev.action!=="labeled"){
  if(ev.action==="opened")for(const[name,color,description]of[["approved","d4f53c","Adds this paper to everyone's Masi"],["paper","2836e0","A paper sent from Masi"]])await api("POST","/labels",{name,color,description});
  // an edit after approval has to be approved again
  await api("DELETE",`/issues/${issue.number}/labels/approved`);await api("POST",`/issues/${issue.number}/labels`,{labels:["paper"]});
  const have=load().papers.find(y=>idOf(y.p)===x.id),sec=s=>Q.filter(q=>q[1]===s).map(q=>`${q[0]}. ${q[5]} [${q[2]}]`).join("\n");
  await say(`**To check: ${have?"replaces a paper already on the list":"new paper"}**\n\n${block(`${title}\nFull marks ${fm}, ${mins} minutes, ${Q.length} questions\n\nSection A\n${sec(1)||"(none)"}\n\nSection B\n${sec(0)||"(none)"}`)}\n\nCompare it with the real paper. If it's right, add the \`approved\` label. If not, close the issue.\n\n<!-- masi:${x.h} -->`);process.exit(0)}
// approved: only the version that was written out above may go in
const C=[];for(let i=1;i<20;i++){const L=await api("GET",`/issues/${issue.number}/comments?per_page=100&page=${i}`);C.push(...L);if(L.length<100)break}
const seen=C.filter(c=>c.user?.login==="github-actions[bot]").map(c=>/<!-- masi:([0-9a-f]{12}) -->\s*$/.exec(c.body)?.[1]).filter(Boolean).at(-1);
if(seen!==x.h){await api("DELETE",`/issues/${issue.number}/labels/approved`);await say("This issue changed after it was checked, so nothing was added. Edit it once more to get a fresh copy to check, then approve that.");process.exit(0)}
git("config","user.name","github-actions[bot]");git("config","user.email","41898282+github-actions[bot]@users.noreply.github.com");
let done=false;for(let i=0;i<5&&!done;i++){const o=load();o.papers=[...o.papers.filter(y=>idOf(y.p)!==x.id),{h:x.h,at:new Date().toISOString().slice(0,10),p:x.p}].sort((a,b)=>idOf(a.p)<idOf(b.p)?-1:1);fs.writeFileSync("papers.json",`{"v":1,"papers":[\n${o.papers.map(y=>JSON.stringify(y)).join(",\n")}\n]}\n`);
  git("add","papers.json");if(!git("status","--porcelain").trim()){done=true;break}git("commit","-qm",`Add ${x.id} (#${issue.number})`);
  try{git("push","-q");done=true}catch{const b=git("rev-parse","--abbrev-ref","HEAD").trim();git("fetch","-q","origin",b);git("reset","-q","--hard",`origin/${b}`);await new Promise(r=>setTimeout(r,1500*(i+1)))}}
if(!done)throw Error("Could not save papers.json. Run this again from the Actions tab.");
await say("Added. Masi picks it up within a day, or straight away from Settings, Papers, Look now. Thank you!");await api("PATCH",`/issues/${issue.number}`,{state:"closed",state_reason:"completed"});
