const express = require("express");
const http = require("http");
const fs = require("fs");
const path = require("path");
const QRCode = require("qrcode");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const PIN = process.env.ADMIN_PIN || "2468";
const DATA_DIR = process.env.DATA_DIR || __dirname;
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB = path.join(DATA_DIR, "data.json");
const blank = { questions: [], settings: { seconds: 60, code: "TECH2026" }, teams: {}, rounds: {}, active: false, round: 1, index: 0, end: null };
let d;
try { d = { ...blank, ...JSON.parse(fs.readFileSync(DB, "utf8")) }; } catch { d = structuredClone(blank); }
d.settings = { ...blank.settings, ...(d.settings || {}) };
d.teams ||= {}; d.rounds ||= {}; d.questions ||= [];
function save() { fs.writeFileSync(DB, JSON.stringify(d, null, 2)); }
function pinOK(req) { return req.get("x-pin") === PIN; }
function admin(req, res, next) { if (!pinOK(req)) return res.status(401).json({ error: "Admin authentication required." }); next(); }
function roundQuestions(round = d.round) { return d.questions.filter(q => Number(q.round) === Number(round)); }
function roundData(round = d.round) { d.rounds[round] ||= {}; return d.rounds[round]; }
function qualified(round) {
  const needed = round === 2 ? 20 : round === 3 ? 10 : 40;
  return Object.values(d.teams).filter(t => round === 1 || t.qualifiedFor >= round).slice(0, needed);
}
function board(round = d.round) {
  const rd = roundData(round);
  return Object.values(rd).filter(x => x.finished).map(x => ({
    id: x.id, name: x.name, members: x.members, timeMs: x.timeMs, time: (x.timeMs / 1000).toFixed(1),
    answered: x.answered, total: roundQuestions(round).length, qualified: !!x.qualified
  })).sort((a,b) => a.timeMs - b.timeMs);
}
function currentState() {
  const qs = roundQuestions();
  const q = qs[d.index];
  return { active:d.active, round:d.round, index:d.index, total:qs.length, end:d.end,
    question:d.active && q ? { text:q.text, options:q.options, difficulty:q.difficulty, seconds:q.seconds || d.settings.seconds } : null,
    settings:{ seconds:d.settings.seconds, code:d.settings.code }, teamCount:Object.keys(d.teams).length };
}
function push() { io.emit("state", currentState()); io.emit("board", { round:d.round, rows:board() }); }
function finishRoundIfDone() {
  const qs = roundQuestions();
  if (d.index >= qs.length) {
    d.active = false; d.end = null;
    const results = board().filter(r => r.answered === r.total).sort((a,b) => a.timeMs - b.timeMs);
    results.forEach((r,i) => {
      const team = d.teams[r.id];
      if (team) team.qualifiedFor = i < (d.round === 1 ? 20 : 10) ? d.round + 1 : (team.qualifiedFor || 0);
      roundData()[r.id].qualified = i < (d.round === 1 ? 20 : 10);
    });
    save(); push(); return true;
  }
  return false;
}
function advance() {
  if (!d.active) return;
  const q = roundQuestions()[d.index];
  const duration = Number(q?.seconds) || d.settings.seconds;
  const rd = roundData();
  // Teams that did not answer receive the full question duration.
  for (const team of qualified(d.round)) {
    const result = rd[team.id];
    if (result && !result.finished && !result.answers[d.index]) {
      result.timeMs += duration * 1000;
      result.answered++;
      result.answers[d.index] = { choice:null, correct:false, elapsedMs:duration*1000, missed:true };
      if (result.answered === roundQuestions(d.round).length) result.finished = true;
    }
  }
  d.index++;
  if (!finishRoundIfDone()) {
    const nextQ = roundQuestions()[d.index];
    d.end = Date.now() + (Number(nextQ?.seconds) || d.settings.seconds) * 1000;
    save(); push();
  }
}
setInterval(() => { if (d.active && d.end && Date.now() >= d.end) advance(); }, 200);

app.use(express.json({ limit:"2mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.get("/api/state", (req,res) => res.json({ state:currentState(), board:board(), teams:Object.keys(d.teams).length }));
app.post("/api/login", (req,res) => {
  const { teamName, members, code } = req.body || {};
  const name = String(teamName || "").trim().slice(0,50);
  const memberList = Array.isArray(members) ? members.map(x=>String(x).trim()).filter(Boolean).slice(0,8) : [];
  if (!name || memberList.length < 1 || String(code || "") !== d.settings.code) return res.status(400).json({error:"Enter a team name, at least one member, and the correct session code."});
  if (Object.values(d.teams).some(t=>t.name.toLowerCase()===name.toLowerCase())) return res.status(409).json({error:"That team name is already registered."});
  if (Object.keys(d.teams).length >= 40) return res.status(409).json({error:"Registration is full. Maximum 40 teams."});
  const id = "TS" + Math.random().toString(36).slice(2,9).toUpperCase();
  d.teams[id] = { id, name, members:memberList, qualifiedFor:1 };
  save(); push(); res.json({ id, name, members:memberList });
});
app.post("/api/admin/auth", (req,res) => res.json({ ok:(req.body||{}).pin === PIN }));
app.post("/api/admin/settings", admin, (req,res) => {
  d.settings.seconds = Math.max(5,Math.min(600,Number(req.body.seconds)||60));
  d.settings.code = String(req.body.code||d.settings.code).trim().slice(0,40);
  save(); push(); res.json({ok:true});
});
const quotas = {1:{Easy:8,Intermediate:7,Hard:5},2:{Easy:7,Intermediate:8,Hard:10},3:{Easy:5,Intermediate:10,Hard:15}};
function shuffle(a) { for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; }
app.post("/api/admin/questions", admin, (req,res) => {
  const input = req.body?.questions;
  if (!Array.isArray(input) || input.length !== 75) return res.status(400).json({error:"Import exactly 75 questions: 20 Easy, 25 Intermediate and 30 Hard."});
  const clean = input.map((x,i)=>({ ...x, id:String(x.id||i+1), difficulty:String(x.difficulty||"").toLowerCase().replace(/^./,c=>c.toUpperCase()), options:Array.isArray(x.options)?x.options.map(String):[], answer:String(x.answer||"").toUpperCase(), text:String(x.text||"").trim() }));
  if(clean.some(x=>!x.text||x.options.length!==4||!["A","B","C","D"].includes(x.answer)||!["Easy","Intermediate","Hard"].includes(x.difficulty))) return res.status(400).json({error:"Every question needs text, four options, an A-D answer and a valid difficulty."});
  const counts = Object.fromEntries(["Easy","Intermediate","Hard"].map(k=>[k,clean.filter(x=>x.difficulty===k).length]));
  if(counts.Easy!==20||counts.Intermediate!==25||counts.Hard!==30) return res.status(400).json({error:"Difficulty totals must be 20 Easy, 25 Intermediate and 30 Hard."});
  const pools = Object.fromEntries(Object.keys(counts).map(k=>[k,shuffle(clean.filter(x=>x.difficulty===k))]));
  let all=[];
  for(let round=1;round<=3;round++){let pack=[];for(const level of ["Easy","Intermediate","Hard"])pack.push(...pools[level].splice(0,quotas[round][level]).map(x=>({...x,round,seconds:Math.max(5,Math.min(600,Number(x.seconds)||d.settings.seconds))})));all.push(...shuffle(pack));}
  d.questions=all; d.active=false; d.round=1; d.index=0; d.end=null; d.rounds={}; save(); push(); res.json({ok:true,count:75});
});
app.post("/api/admin/start", admin, (req,res) => {
  const round=Math.max(1,Math.min(3,Number(req.body.round)||1));
  const qs=roundQuestions(round), expected=round===1?20:round===2?25:30;
  if(qs.length!==expected) return res.status(400).json({error:"Import the complete 75-question bank before starting."});
  const entrants=qualified(round);
  if(round===1 && entrants.length===0) return res.status(400).json({error:"Register teams before starting Round 1."});
  if(round>1 && entrants.length < (round===2?1:1)) return res.status(400).json({error:"No qualified teams are available for this round."});
  d.active=true; d.round=round; d.index=0; d.end=Date.now()+(Number(qs[0].seconds)||d.settings.seconds)*1000;
  const rd=roundData(round); entrants.forEach(t=>rd[t.id]={id:t.id,name:t.name,members:t.members,timeMs:0,answered:0,answers:{},finished:false,qualified:false});
  save(); push(); res.json({ok:true,round,teams:entrants.length});
});
app.post("/api/admin/next", admin, (req,res)=>{advance();res.json({ok:true});});
app.get("/api/admin/export", admin, (req,res)=>res.json({questions:d.questions,settings:d.settings}));
app.get("/api/admin/qr", admin, async (req,res)=>{try{const origin=req.get("origin")||`${req.protocol}://${req.get("host")}`;res.json({data:await QRCode.toDataURL(origin,{width:280,margin:2}),url:origin});}catch(e){res.status(500).json({error:"Could not create QR code."});}});
app.get("/api/admin/teams", admin, (req,res)=>res.json({teams:Object.values(d.teams),round1:board(1),round2:board(2),round3:board(3)}));
app.post("/api/answer", (req,res)=>{
  const {id,choice}=req.body||{}, team=d.teams[id], qs=roundQuestions(), q=qs[d.index];
  if(!d.active||!team||!q) return res.status(400).json({error:"There is no active question."});
  const rd=roundData(), result=rd[id];
  if(!result) return res.status(403).json({error:"Your team has not qualified for this round."});
  if(result.answers[d.index]) return res.status(409).json({error:"Your team has already answered this question."});
  const duration=Number(q.seconds)||d.settings.seconds;
  const remaining=Math.max(0,Math.min(duration*1000,d.end-Date.now()));
  const elapsed=duration*1000-remaining;
  const correct=String(choice).toUpperCase()===q.answer;
  result.answers[d.index]={choice:String(choice).toUpperCase(),correct,elapsedMs:elapsed,missed:false};
  result.timeMs+=elapsed; result.answered++;
  if(result.answered===qs.length){result.finished=true; result.completedAt=Date.now();}
  save(); io.emit("board",{round:d.round,rows:board()}); res.json({ok:true,finished:result.finished});
});
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
server.listen(PORT,()=>console.log(`TECHSPRINT running on port ${PORT}`));
