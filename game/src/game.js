import {createMaze,directions,chestSites,difficultyFor} from './maze.js';
import sheetUrl from './assets/sprites.png';
import {names} from './players.js';
import {letters,pixelText,bitmap} from './pixels.js';

const $ = (id) => document.getElementById(id);
const recordings = {
  cat: () => import('./cat-samples.js'),
  dog: () => import('./dog-samples.js'),
  goat: () => import('./goat-samples.js'),
};
const logo = $('logo');
const title = 'INVISIBLE MAZE';
logo.width = [...title].reduce((n,c) => n+(letters[c]?.[0].length ?? 3)+1, -1);
logo.height = 5;
const ink = logo.getContext('2d');
ink.fillStyle = '#e4eddd';
let offset = 0;
for (const c of title) {
  letters[c]?.forEach((row,y) => [...row].forEach((bit,x) => {if(bit==='1') ink.fillRect(offset+x,y,1,1)}));
  offset += (letters[c]?.[0].length ?? 3)+1;
}

const board = $('board'), ctx = board.getContext('2d');
// What the page running the game may supply through start(). Each has a
// default, so a page that passes nothing gets random mazes and progress kept
// in this browser.
const browserStorage = {
  load() { return JSON.parse(localStorage.getItem('maze.players')); },
  save(data) { localStorage.setItem('maze.players',JSON.stringify(data)); },
  clear() { localStorage.removeItem('maze.players'); },
};
const host = {seed: undefined, storage: browserStorage, onWin: undefined};
// With a seed, every player gets the same mazes in the same order.
const seeded = () => host.seed !== undefined;
let mazeCount = 0;
const randomMaze = () => createMaze(8, 8, crypto.getRandomValues(new Uint32Array(1))[0]);
// A player who has never cleared a maze starts on an easy one.
function newMaze(){
  if(seeded()) return createMaze(8, 8, (host.seed + mazeCount++) >>> 0);
  for(;;){
    const level=randomMaze();
    if(progress.cleared || difficultyFor(level.solution.length-1)==='EASY') return level;
  }
}

const chestInterval=3;
let progress={owned:['classic'],active:'classic',remaining:2,pending:false,cleared:false};
// Storage may answer at once or with a promise, and may fail. The game carries on either way.
function save(){
  try { Promise.resolve(host.storage.save({...progress,owned:[...progress.owned]})).catch(()=>{}); } catch {}
}
const locked=()=>Object.keys(names).filter(id=>!progress.owned.includes(id));
let chest=null, carrying=false;
function generate(){
  chest=null;
  carrying=false;
  // Reddit ties treasure to the post. Standalone games use personal progress.
  const due=host.chestLevel ?? (progress.remaining===1);
  if(!due || !locked().length) return newMaze();
  if(seeded()){
    // Keep the daily maze fixed. If no dead end is reachable before the flag,
    // use a free cell on the route instead of skipping this game's chest.
    const level=newMaze(), sites=chestSites(level);
    if(!sites.length) sites.push(...level.solution.slice(1,-1).filter(cell=>cell!==level.eyeCell));
    chest=sites[host.seed%sites.length];
    return level;
  }
  for(;;){
    const level=newMaze(), sites=chestSites(level);
    if(sites.length){
      chest=sites[Math.floor(Math.random()*sites.length)];
      return level;
    }
  }
}
// The first maze is made in start(), once saved progress has been read.
let maze=null;
let position=0, attempt=1, won=false, sound=true, audio;
let collisionTimer = null;
let collisionDirection = null;
const trail = [0];
import {themes, themeIndexFor} from './themes.js';
// Every sprite is a 16 by 16 tile in assets/sprites.png, drawn in its own
// colours. The one exception is magenta, which stands for a colour the maze's
// theme picks: the flag and the ghost's starting square use it.
// The first rows are the players, in the order of `names`. Each row holds, left
// to right: the calm face, three wall-hit faces (startled, annoyed, dazed),
// the mark where its trail begins,
// the mark it leaves on each step, if any; a strip of its trail, running left
// to right along row 8; and the joint drawn where its trail turns.
// The last row holds the maze's own items listed below, one to a tile.
const tileSize = 16;
const art = {start: 4, step: 5, strip: 6, joint: 7};
// The wall-hit face climbs one column every few hits in a maze. Past the last
// column any of them can turn up.
const hurtFaces = art.start - 1, hitsPerFace = 3;
let hurtFace = 0;
const items = {eye: 0, flag: 1, chest: 2, chestOpen: 3, carried: 4};
const sheet = new Image();
// The game waits for the sheet, so no tile is ever drawn blank.
const sheetReady = new Promise(done => { sheet.onload = sheet.onerror = done; });
sheet.src = sheetUrl;
const tiles = new Map();
function tile(column,row,theme='') {
  const key = column+','+row+','+theme;
  if (tiles.has(key)) return tiles.get(key);
  const art = document.createElement('canvas');
  art.width = art.height = tileSize;
  if (!sheet.naturalWidth) return art;
  const paint = art.getContext('2d');
  paint.drawImage(sheet,column*tileSize,row*tileSize,tileSize,tileSize,0,0,tileSize,tileSize);
  if (theme) {
    const {data} = paint.getImageData(0,0,tileSize,tileSize);
    paint.fillStyle = theme;
    for (let i=0;i<data.length;i+=4) {
      if (data[i+3] && data[i]===255 && !data[i+1] && data[i+2]===255) paint.fillRect(i/4%tileSize,Math.floor(i/4/tileSize),1,1);
    }
  }
  tiles.set(key,art);
  return art;
}
const item = (name,theme) => tile(items[name],Object.keys(names).length,theme);
const playerTile = (kind,column,theme) => tile(column,Object.keys(names).indexOf(kind),theme);
// Face is -1 for the calm face, or 0 to 2 for a wall-hit face.
const ghostTile = (kind,face=-1) => playerTile(kind,face+1);
// The same tile turned on its side, for a trail running up or down.
const turnedTiles = new Map();
function turned(art) {
  if (!turnedTiles.has(art)) {
    const side = document.createElement('canvas');
    side.width = side.height = tileSize;
    const paint = side.getContext('2d');
    paint.setTransform(0,1,1,0,0,0);
    paint.drawImage(art,0,0);
    turnedTiles.set(art,side);
  }
  return turnedTiles.get(art);
}
const pixelsOf = art => art.getContext('2d').getImageData(0,0,tileSize,tileSize).data;
const blank = art => !pixelsOf(art).some((value,i) => i%4===3 && value);
function drawGhost(x,y,size,kind,face) {
  ctx.drawImage(ghostTile(kind,face),Math.round(x-size/2),Math.round(y-size/2),size,size);
}
// A player's colour is the one its calm tile uses most.
function playerColor(kind) {
  const {data} = ghostTile(kind).getContext('2d').getImageData(0,0,tileSize,tileSize);
  const counts = {};
  let most;
  for (let i=0;i<data.length;i+=4) {
    if (!data[i+3] || (data[i]===16 && data[i+1]===25 && data[i+2]===22)) continue;
    const color = 'rgb('+data[i]+' '+data[i+1]+' '+data[i+2]+')';
    counts[color] = (counts[color] || 0)+1;
    if (!most || counts[color]>counts[most]) most = color;
  }
  return most;
}
function updateCredit() {
  const link = $('credit');
  const animal = progress.active;
  link.hidden = !Object.hasOwn(recordings, animal);
  if (link.hidden) return;
  link.href = './' + animal + '-credit.txt';
  const label=names[animal]+' credit';
  link.setAttribute('aria-label',label);
  link.replaceChildren(pixelText(label));
}
let themeIndex = Math.floor(Math.random() * themes.length);
// Unlocks select the next player. Keep the completed trail and portrait intact.
let finisher;
const displayedPlayer = () => won && finisher ? finisher : progress.active;
let shades;
function applyTheme() {
  const hue = themes[themeIndex];
  updateCredit();
  shades = [55, 82, 64, 92].map(light => 'hsl(' + hue + ' 95% ' + light + '%)');
  document.documentElement.style.setProperty('--hue', hue);
}
applyTheme();
const moves = [];
const voices = new Set();

function stopPlayback() {
  pendingNotes.clear();
  for (const osc of voices) osc.stop();
  voices.clear();
}
let usedVision = false;
let previewTimer = null;

function resetVision() {
  clearTimeout(previewTimer);
  previewTimer = null;
  usedVision = false;
}

function checkVision() {
  if (!usedVision && !won && position === maze.eyeCell && collisionTimer === null) {
    usedVision = true;
    $('message').textContent = 'Walls visible for a second and a half. Vision used for this try.';
    previewTimer = setTimeout(() => {
      previewTimer = null;
      draw();
    }, 1500);
  }
}

const audioPeak = 0.63;

const picker=$('picker');
$('close').replaceChildren(bitmap(['11000011','11100111','01111110','00111100','00111100','01111110','11100111','11000011']));
// The win panel is lettered in the board's own art pixels.
$('cleared').replaceChildren(...['Maze clear','Maze','Clear'].map((words,i)=>{
  const art=pixelText(words,2);
  art.classList.add(i ? 'tall' : 'wide');
  return art;
}));
$('again').replaceChildren(pixelText('Next maze'));
// Wipe the save. The first press arms the button and the second confirms.
let wipeArmed=false;
function wipeLabel(){
  const button=$('wipe');
  button.setAttribute('aria-label',wipeArmed?'Confirm: delete all progress':'Delete all progress');
  button.classList.toggle('armed',wipeArmed);
  button.replaceChildren(pixelText(wipeArmed?'Sure?':'Reset all'));
}
$('wipe').onclick=()=>{
  if(!wipeArmed){
    wipeArmed=true;
    wipeLabel();
    return;
  }
  try { Promise.resolve(host.storage.clear()).catch(()=>{}).then(()=>location.reload()); }
  catch { location.reload(); }
};
function choose(){
  const label='Avatar';
  const heading=$('heading');
  heading.setAttribute('aria-label',label);
  heading.replaceChildren(pixelText(label));
  wipeArmed=false;
  wipeLabel();
  $('choices').replaceChildren();
  for(const id of Object.keys(names)){
    const button=document.createElement('button');
    const known=progress.owned.includes(id);
    button.disabled=!known;
    if(known){
      const icon=document.createElement('canvas');
      icon.width=icon.height=16;
      icon.getContext('2d').drawImage(ghostTile(id),0,0);
      button.setAttribute('aria-label',names[id]);
      button.append(icon,pixelText(names[id]));
      button.setAttribute('aria-pressed',String(id===progress.active));
    }else{
      button.append(pixelText('?'));
      button.setAttribute('aria-label','Locked avatar');
    }
    button.onclick=()=>{
      cancelIntro();
      progress.active=id;
      save();
      picker.close();
      updateCredit();
      update();
      if(sound) tone(hz(67),0,'triangle',0.42);
      if(won) $('again').focus();
    };
    $('choices').append(button);
  }
  picker.showModal();
}
$('switch').onclick=choose;

// A chest carried to the flag opens on one locked player, picked at random,
// and shows it off. The scene is 64 by 64, two art pixels to each of its own.
const reveal=$('reveal');
const stage=$('showcase').getContext('2d');
const calm=matchMedia('(prefers-reduced-motion: reduce)');
const sparkles=[[5,6],[58,8],[7,57],[57,59]];
let revealFrame=0;
function showcase(id,t){
  stage.clearRect(0,0,64,64);
  stage.imageSmoothingEnabled=false;
  const out=t>=900;
  // Rays burst from the chest, then turn slowly behind the player.
  const reach=t<700 ? 0 : t<800 ? 13 : t<900 ? 23 : 32;
  const turn=calm.matches ? 0 : Math.floor(t/110)*Math.PI/48;
  for(let y=0;y<64;y++) for(let x=0;x<64;x++){
    const dx=x-31.5, dy=y-31.5, far=Math.hypot(dx,dy);
    const core=out ? 20 : 0;
    const spot=(Math.atan2(dy,dx)+Math.PI+turn)/(Math.PI/8);
    const long=Math.floor(spot)%2===0;
    const tip=long ? reach : reach-6;
    if(far<core || far>=tip) continue;
    // Each ray narrows to a point.
    if(Math.abs(spot-Math.floor(spot)-.5)>.5*(1-(far-core)/(tip-core))) continue;
    stage.fillStyle=long ? '#ffce52' : '#7a5a1c';
    stage.fillRect(x,y,1,1);
  }
  const tile=ghostTile(id);
  if(out){
    const bob=calm.matches ? 0 : Math.floor(t/420)%2;
    stage.drawImage(tile,16,16-bob,32,32);
    stage.fillStyle='#ffe28a';
    sparkles.forEach(([x,y],i)=>{
      if(!calm.matches && Math.floor(t/260+i*1.7)%3===0) return;
      stage.fillRect(x-1,y,3,1);
      stage.fillRect(x,y-1,1,3);
    });
  }else if(t>=800) stage.drawImage(tile,24,24);
  else{
    // The chest rattles, then its lid lifts.
    const open=t>=700;
    const shake=t<150 || open ? 0 : [0,-1,0,1][Math.floor(t/70)%4];
    stage.drawImage(item(open ? 'chestOpen' : 'chest'),15+shake,15,32,32);
  }
}
function unlock(playChime=true){
  const pool=locked();
  progress.pending=false;
  if(!pool.length){ save(); return false; }
  const id=pool[Math.floor(Math.random()*pool.length)];
  progress.owned.push(id);
  progress.active=id;
  save();
  updateCredit();
  update();
  const name=$('unlocked');
  name.setAttribute('aria-label',names[id]+' unlocked');
  name.style.color=playerColor(id);
  name.replaceChildren(pixelText(names[id],3));
  reveal.classList.remove('shown');
  reveal.showModal();
  const began=performance.now();
  let chimed=false;
  const frame=now=>{
    const t=calm.matches ? 5000 : now-began;
    showcase(id,t);
    if(playChime && t>=800 && !chimed){
      // The new player sings itself in.
      chimed=true;
      stopPlayback();
      [60,64,67,72].forEach((note,i)=>tone(hz(note),i*.09,'triangle',i<3 ? .12 : .42));
    }
    if(t>=1100 && !reveal.classList.contains('shown')){
      reveal.classList.add('shown');
      $('ok').focus();
    }
    if(!calm.matches) revealFrame=requestAnimationFrame(frame);
  };
  frame(began);
  return true;
}
$('ok').replaceChildren(pixelText('OK'));
reveal.onclick=()=>{ if(reveal.classList.contains('shown')) reveal.close(); };
reveal.onclose=()=>{
  cancelAnimationFrame(revealFrame);
  if(won) $('again').focus();
};
$('close').onclick=()=>picker.close();
$('unlock').onclick=()=>{
  progress.owned=Object.keys(names);
  carrying=false;
  chest=null;
  save();
  update();
  choose();
};
// Debug: drop a chest into this maze so an unlock can be tested straight away.
// A maze with no dead end to hold one is swapped for a new maze that has one.
$('chest').onclick=()=>{
  if(!maze || won || !locked().length) return;
  const sites=chestSites(maze).filter(cell=>cell!==position);
  if(sites.length){
    chest=sites[Math.floor(Math.random()*sites.length)];
    carrying=false;
  }else{
    progress.remaining=1;
    startLevel();
  }
  update();
};
// Debug: jump the try counter forward to see the later wall-hit faces.
$('bump').onclick=()=>{
  attempt+=25;
  update();
};
// Debug: go back to owning only the first player.
$('lock').onclick=()=>{
  progress.owned=['classic'];
  progress.active='classic';
  progress.pending=false;
  save();
  updateCredit();
  update();
};

// Pick the nearest recording on a logarithmic pitch scale, then tune the
// remaining interval without flattening the natural pitch bend of the call.
const sampleBuffers = new Map();
const loadedSamples = new Map();
const pendingNotes = new Map();
let lastBleat;
function playSample(animal, freq, start) {
  const samples = loadedSamples.get(animal);
  const distance = root => Math.abs(Math.log2(freq / root));
  const root = Object.keys(samples).reduce((a,b) => distance(a) < distance(b) ? a : b);
  const key = animal + root;
  if (!sampleBuffers.has(key)) {
    const bytes = Uint8Array.from(atob(samples[root]), c => c.charCodeAt(0));
    const pcm = new Int16Array(bytes.buffer);
    const buffer = audio.createBuffer(1, pcm.length, 24000);
    buffer.getChannelData(0).set(Float32Array.from(pcm, n => n / 32768));
    sampleBuffers.set(key, buffer);
  }
  const source = audio.createBufferSource();
  source.buffer = sampleBuffers.get(key);
  source.playbackRate.value = freq / root;
  const gain = audio.createGain();
  gain.gain.value = audioPeak;
  if (animal === 'goat') {
    // Let a single bleat ring out, but separate quick moves and scheduled hints.
    lastBleat?.setTargetAtTime(0, start, 0.015);
    lastBleat = gain.gain;
  }
  source.connect(gain).connect(audio.destination);
  voices.add(source);
  source.onended = () => voices.delete(source);
  source.start(start);
}
// Keep intervals intact while the first recording downloads. Stopping playback
// drops the queue, including when a player moves during a loading hint.
function queueSample(animal, freq, start, duration) {
  const note = {freq, start, duration};
  const pending = pendingNotes.get(animal);
  if (pending) {
    pending.push(note);
    return;
  }
  const notes = [note];
  pendingNotes.set(animal, notes);
  recordings[animal]().then(module => module.default, () => null).then(samples => {
    if (samples) loadedSamples.set(animal, samples);
    if (pendingNotes.get(animal) !== notes) return;
    pendingNotes.delete(animal);
    const shift = Math.max(0, audio.currentTime + 0.01 - notes[0].start);
    if (hintEndsAt) hintEndsAt += shift;
    for (const note of notes) {
      const at = note.start + shift;
      if (samples) playSample(animal, note.freq, at);
      else synth('classic', note.freq, at, 'triangle', note.duration);
    }
  });
}
function tone(freq, delay = 0, wave = 'square', duration = 0.09, baseTime) {
  if (!sound || !window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
  const start = (baseTime ?? audio.currentTime) + delay;
  // Keep the wall warning independent of the selected voice.
  const style = wave === 'square' ? 'classic' : progress.active;
  if (loadedSamples.has(style)) return playSample(style, freq, start);
  if (Object.hasOwn(recordings, style)) return queueSample(style, freq, start, duration);
  synth(style, freq, start, wave, duration);
}
function synth(style, freq, start, wave, duration) {
  const gain = audio.createGain();
  // Every voice is one or more oscillators feeding the note's envelope.
  const play = (type, rate = 1) => {
    const osc = audio.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq * rate, start);
    osc.connect(gain);
    voices.add(osc);
    osc.onended = () => voices.delete(osc);
    osc.start(start);
    osc.stop(start + duration + 0.01);
    return osc.frequency;
  };
  let peak = audioPeak;
  if (style === 'whistle') {
    // Bird sings a rising chirp, takes a breath, then lands on the
    // direction note two octaves up. Short victory notes keep the same shape.
    duration = Math.min(duration, 0.13);
    const at = fraction => start + duration * fraction;
    const pitch = play('sine', 3.2);
    pitch.exponentialRampToValueAtTime(freq * 5.1, at(0.24));
    pitch.exponentialRampToValueAtTime(freq * 4.6, at(0.33));
    pitch.setValueAtTime(freq * 3.6, at(0.43));
    pitch.exponentialRampToValueAtTime(freq * 4.5, at(0.55));
    pitch.exponentialRampToValueAtTime(freq * 4, at(0.72));
    gain.connect(audio.destination);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak * 0.32, at(0.05));
    gain.gain.linearRampToValueAtTime(0, at(0.33));
    gain.gain.setValueAtTime(0, at(0.43));
    gain.gain.linearRampToValueAtTime(peak * 0.4, at(0.49));
    gain.gain.linearRampToValueAtTime(peak * 0.26, at(0.72));
    gain.gain.linearRampToValueAtTime(0, at(1));
    return;
  }
  if (style === 'robot' && host.robotBeep) {
    // A steady octave-up tone with a short plateau and click-free edges.
    duration = Math.min(duration, 0.105);
    play('sine', 2);
    gain.connect(audio.destination);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak * 0.55, start + 0.004);
    gain.gain.setValueAtTime(peak * 0.55, start + duration * 0.72);
    gain.gain.linearRampToValueAtTime(0, start + duration);
    return;
  }
  if (style === 'bee') {
    // Two saws a hair apart beat against each other, and a fast wobble in
    // the volume turns that into a buzz.
    play('sawtooth');
    play('sawtooth', 1.012);
    peak *= 0.55;
    const wobble = audio.createOscillator();
    const depth = audio.createGain();
    wobble.frequency.value = 32;
    depth.gain.value = 0.35;
    const buzz = audio.createGain();
    wobble.connect(depth).connect(buzz.gain);
    gain.connect(buzz).connect(audio.destination);
    voices.add(wobble);
    wobble.onended = () => voices.delete(wobble);
    wobble.start(start);
    wobble.stop(start + duration + 0.01);
  } else {
    gain.connect(audio.destination);
  }
  if (style === 'bat') {
    duration = Math.min(duration, 0.13);
    const pitch = play('sine', 3);
    pitch.exponentialRampToValueAtTime(freq * 2, start + 0.035);
    peak *= 0.6;
  } else if (style === 'crab') {
    duration = Math.min(duration, 0.095);
    const pitch = play('triangle', 4);
    pitch.exponentialRampToValueAtTime(freq, start + 0.009);
    play('sine');
    peak *= 0.55;
  } else if (style === 'fish') {
    // A bubble: the pitch rises quickly from below the note.
    const pitch = play('sine');
    pitch.setValueAtTime(freq * 0.5, start);
    pitch.exponentialRampToValueAtTime(freq, start + 0.05);
  } else if (style === 'robot') {
    // A chip arpeggio: the note and its octave, flicking back and forth.
    const pitch = play('square');
    for (let t = 0, flip = 0; t < duration; t += 0.022, flip++) {
      pitch.setValueAtTime(freq * (flip % 2 ? 2 : 1), start + t);
    }
    peak *= 0.6;
  } else if (style !== 'bee') {
    play(style === 'classic' ? wave : style);
  }
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(peak, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
}

// Transpose movement and victory together. Keep the same key on retries.
const musicalKeys = [-5, -3, -2, 0, 2, 4];
const keyNames = ['G', 'A', 'B♭', 'C', 'D', 'E'];
function nextIndex(count, previous) {
  const pick = Math.floor(Math.random() * (count - 1));
  return pick >= previous ? pick + 1 : pick;
}
let keyIndex = Math.floor(Math.random() * musicalKeys.length);
const hz = midi => 440 * 2 ** ((midi + musicalKeys[keyIndex] - 69) / 12);

const noteDuration = 0.42;
// Up, right, down, left. Vertical moves use the highest and lowest notes.
const directionNotes = [72, 67, 60, 64];

const hintInterval = 0.3;
function playMove(dir, baseTime) {
  tone(hz(directionNotes[dir]), 0, 'triangle', noteDuration, baseTime);
}

let introPending = false;
let hintEndsAt = 0;

const icons={
  play:['1000000','1110000','1111100','1111111','1111100','1110000','1000000'],
  audio:['000100100','001100010','111101001','111101001','111101001','001100010','000100100'],
  mute:['0001000000','0011010001','1111001010','1111000100','1111001010','0011010001','0001000000'],
  arrow:['000010000','000111000','001111100','011111110','111111111','000111000','000111000','000111000','000111000']
};
const moveButtons = $('pad').querySelectorAll('[data-dir]');
for (const button of moveButtons) {
  const arrow=bitmap(icons.arrow);
  arrow.style.transform='rotate('+90*Number(button.dataset.dir)+'deg)';
  button.replaceChildren(arrow);
}
const hintButton = $('intro');
let hintReadyAt = 0, hintTimer;
function updateHint() {
  clearTimeout(hintTimer);
  const remaining = Math.max(0, hintReadyAt - performance.now());
  const seconds = Math.ceil(remaining / 1000);
  hintButton.hidden = won;
  hintButton.disabled = won || seconds > 0;
  hintButton.title = seconds ? 'Hint ready in '+seconds+'s' : 'Play hint';
  hintButton.setAttribute('aria-label', hintButton.title);
  if (!won && seconds) {
    hintTimer = setTimeout(updateHint, remaining - (seconds - 1) * 1000 + 5);
  }
}
hintButton.replaceChildren(bitmap(icons.play));
hintButton.onclick = () => {
  if (won || performance.now() < hintReadyAt) return;
  hintButton.classList.remove('inviting');
  cancelIntro();
  sound = true;
  soundIcon();
  playIntro();
};
function cancelIntro() {
  introPending = false;
  hintEndsAt = 0;
  stopPlayback();
}

function playIntro() {
  if (won) return;
  if (!sound || !window.AudioContext) return;
  audio ??= new AudioContext();
  introPending = true;
  const level = maze;
  function begin() {
    if (!introPending || maze !== level || audio.state !== 'running') return;
    introPending = false;
    hintReadyAt = performance.now() + 30000;
    updateHint();
    const start = audio.currentTime + 0.08;
    const path = maze.solution;
    hintEndsAt = start + (path.length - 2) * hintInterval + noteDuration;
    path.slice(1).forEach((cell, i) => {
      const delta = cell - path[i];
      const dir = directions.findIndex(([x, y]) => x + y * maze.cols === delta);
      playMove(dir, start + i * hintInterval);
    });
  }
  if (audio.state === 'running') begin();
  else {
    // Browsers may require a gesture before the first level can play audio.
    audio.resume().then(begin).catch(() => {});
  }
}
let playedVictoryFor = null;
function playVictory() {
  if (playedVictoryFor === maze || !sound || !window.AudioContext || !moves.length) return;
  audio ??= new AudioContext();
  playedVictoryFor = maze;
  // Continue one beat after the final movement sound.
  const beat = 0.22;
  const start = audio.currentTime + beat;
  moves.forEach((move, i) => playMove(move.dir, start + i * beat));
}
function soundIcon() {
  $('sound').replaceChildren(bitmap(sound?icons.audio:icons.mute));
  $('sound').setAttribute('aria-label',sound?'Mute sound':'Enable sound'); $('sound').setAttribute('aria-pressed',String(sound));
}
$('sound').onclick=()=>{sound=!sound;if(!sound)cancelIntro();else if(won)playVictory();soundIcon()};
soundIcon();

// Respect the preference saved by earlier versions.
let vibration = typeof navigator.vibrate === 'function';
if (vibration) {
  try { vibration = localStorage.getItem('maze.vibration') !== 'off'; } catch {}
}
// The board is drawn in device pixels. An art pixel is a whole number of
// them and a cell is a whole, even number of art pixels, so every mark sits
// on one grid. Screen pixels left over become the border around the board.
// The player is 16 art pixels wide, so a cell is never under 18.
let margin = 5, cellSize = 20, artPixel = 1, inset = 0;
function layout(cols) {
  const room = Math.min(board.width, board.height);
  // The largest art pixel that still leaves 18 to a cell, or one size down
  // when that fills more of the space. A cell stays at 18 to 22 art pixels
  // unless the art pixel is only a screen pixel or two.
  const top = Math.max(1, Math.floor(room / (cols * 18 + 2)));
  let best = 0;
  for (const unit of [top, top - 1]) {
    if (unit < 1) continue;
    let count = 2 * Math.floor((room / unit - 2) / (2 * cols));
    if (unit < top) count = Math.min(count, 22);
    count = Math.max(count, 18);
    if (unit * count <= best) continue;
    best = unit * count;
    artPixel = unit;
    cellSize = best;
  }
  const slack = room - cols * cellSize;
  margin = Math.max(artPixel, Math.floor(slack / 2 / artPixel) * artPixel);
  inset = Math.max(0, Math.floor((slack - 2 * margin) / 2));
}
let debug = false;
$('debug').onclick = () => {
  debug = !debug;
  $('debug').setAttribute('aria-pressed', String(debug));
  draw();
};
// A trail is its player's strip repeated from square to square, with the
// joint wherever it turns. The strip is pinned to the board, so its pattern
// runs on unbroken across turns and retraced steps.
// How each player's step mark sits: a paw turns to face the way it went, a
// lily pad flips every other step, a slime streak or a chip lies along the trail.
const stampTurns = {dog:'rotate', sine:'flip', square:'lie', robot:'lie'};
const wrap = t => (t%tileSize+tileSize)%tileSize;
// How far the middle of a strip sits from row 8 at a point along it.
function stripMiddle(strip,t) {
  const data = pixelsOf(strip);
  let sum = 0, count = 0;
  for (let y=0;y<tileSize;y++) if (data[(y*tileSize+wrap(t))*4+3]) { sum += y; count++; }
  return count ? Math.round(sum/count)-tileSize/2 : 0;
}

function drawTrail(cols,cw,ch,pixel) {
  const kind=displayedPlayer(), hue=themes[themeIndex];
  const half=tileSize/2, size=tileSize*pixel;
  // Square centres, in art pixels.
  const center = cell => [
    Math.round((margin+(cell%cols+.5)*cw)/pixel),
    Math.round((margin+(Math.floor(cell/cols)+.5)*ch)/pixel),
  ];
  const across = i => Math.abs(trail[i]-trail[i-1])===1;
  // The ghost's trail takes the theme colour, light and dark by turns, so
  // each step can be counted.
  const theme = i => kind==='classic' ? 'hsl('+hue+(i%2 ? ' 70% 40%)' : ' 95% 85%)') : '';
  const step = playerTile(kind,art.step);
  const stamps = new Map();
  for (let i=1;i<trail.length;i++) {
    const from=trail[i-1], to=trail[i];
    const [x,y]=center(from), [endX,endY]=center(to);
    const strip=playerTile(kind,art.strip,theme(i));
    const horizontal=across(i);
    if (horizontal) {
      for (let t=Math.min(x,endX);t<=Math.max(x,endX);t++)
        ctx.drawImage(strip,wrap(t),0,1,tileSize,t*pixel,(y-half)*pixel,pixel,size);
    } else {
      const side=turned(strip);
      for (let t=Math.min(y,endY);t<=Math.max(y,endY);t++)
        ctx.drawImage(side,0,wrap(t),tileSize,1,(x-half)*pixel,t*pixel,size,pixel);
    }
    if (i>1 && across(i-1)!==horizontal)
      ctx.drawImage(playerTile(kind,art.joint,theme(i)),(x-half)*pixel,(y-half)*pixel,size,size);
    // A step mark sits on the middle of the strip.
    const mark={x:Math.round((x+endX)/2),y:Math.round((y+endY)/2),
      angle:Math.atan2(endY-y,endX-x)+Math.PI/2,flip:i%2,upright:!horizontal};
    if (horizontal) mark.y+=stripMiddle(strip,mark.x);
    else mark.x+=stripMiddle(strip,mark.y);
    stamps.set(Math.min(from,to)+':'+Math.max(from,to),mark);
  }
  // Each player has a distinct starting mark.
  if (trail.length>1) {
    const [x,y]=center(trail[0]);
    ctx.drawImage(playerTile(kind,art.start,'hsl('+hue+' 95% 85%)'),(x-half)*pixel,(y-half)*pixel,size,size);
  }
  // Paint step marks last so adjoining strips cannot cover one.
  if (blank(step)) return;
  for (const mark of stamps.values()) {
    ctx.save();
    ctx.translate(mark.x*pixel,mark.y*pixel);
    const turn=stampTurns[kind];
    if (turn==='rotate') ctx.rotate(mark.angle);
    if (turn==='flip' && mark.flip) ctx.scale(-1,1);
    if (turn==='lie' && mark.upright) ctx.transform(0,1,1,0,0,0);
    ctx.drawImage(step,-size/2,-size/2,size,size);
    ctx.restore();
  }
}

function draw() {
  if (!maze) return;
  const count = maze.solution.length - 1;
  const tail = noteDuration;
  $('route-info').textContent = debug ? count + ' moves · ~' + ((count - 1) * hintInterval + tail).toFixed(1) + 's hint' : '';
  const {cols,rows,walls}=maze;
  layout(cols);
  const cw=cellSize,ch=cellSize,pixel=artPixel;
  const w=margin*2+cols*cw,h=margin*2+rows*ch;
  const snap=value=>Math.round(value/pixel)*pixel;
  // The page's own pixel art is drawn at the same size, given in CSS pixels.
  const shown=board.getBoundingClientRect().width;
  if(shown) document.documentElement.style.setProperty('--pixel',pixel*shown/board.width+'px');
  ctx.setTransform(1,0,0,1,0,0);
  ctx.clearRect(0,0,board.width,board.height);
  ctx.setTransform(1,0,0,1,inset,inset);
  ctx.imageSmoothingEnabled=false;
  function rect(x,y,width,height,color){ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),Math.round(width),Math.round(height))}
  // Dots trace the edges of every cell so each square can be counted.
  // A cell edge has a dot at each end, one in the middle and one at each
  // quarter, as near as the grid allows.
  const gridSteps=4, span=cw/pixel, quarter=Math.floor(span/4);
  const stops=[0,quarter,span/2,span-quarter];
  const along=i=>margin+(Math.floor(i/gridSteps)*span+stops[i%gridSteps]-1)*pixel;
  for(let r=0;r<=rows*gridSteps;r++) for(let c=0;c<=cols*gridSteps;c++){
    if(r%gridSteps && c%gridSteps) continue;
    rect(along(c),along(r),pixel,pixel,'#25352d');
  }
  const thickness=2*pixel;
  function wall(x,y,dx,dy){
    const left=x-thickness/2,top=y-thickness/2;
    rect(left,top,dx+thickness,dy+thickness,shades[2]);
  }
  if (debug || won || previewTimer !== null) walls.forEach((mask,i)=>{
    const x=margin+i%cols*cw,y=margin+Math.floor(i/cols)*ch;
    if(mask&1)wall(x,y,cw,0);
    if(mask&8)wall(x,y,0,ch);
    if(i%cols===cols-1)wall(x+cw,y,0,ch);
    if(i>=walls.length-cols)wall(x,y+ch,cw,0);
  });
  // Draw an item's tile in the middle of a cell.
  function sprite(cell,name,theme){
    const size=tileSize*pixel;
    const x=margin+(cell%cols+.5)*cw-size/2, y=margin+(Math.floor(cell/cols)+.5)*ch-size/2;
    ctx.drawImage(item(name,theme),x,y,size,size);
  }
  ctx.lineWidth = Math.max(3, Math.min(cw, ch) * 0.11);
  ctx.lineJoin = ctx.lineCap = 'round';
  drawTrail(cols, cw, ch, pixel);
  if (debug) {
    ctx.beginPath();
    maze.solution.forEach((cell, i) => {
      const x = margin + (cell % cols + 0.5) * cw;
      const y = margin + (Math.floor(cell / cols) + 0.5) * ch;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.strokeStyle = '#85dcff';
    ctx.stroke();
  }
  if(chest!==null && !carrying && !won){
    sprite(chest,'chest');
  }
  if (!usedVision && !won) sprite(maze.eyeCell,'eye');
  sprite(maze.finish,'flag',shades[1]);
  const [dx, dy] = collisionDirection ?? [0, 0];
  for (const button of moveButtons) {
    button.classList.toggle('blocked', directions[Number(button.dataset.dir)] === collisionDirection);
  }
  if (!won) {
    const size = 16 * pixel;
    const x = snap(margin + (position % cols + 0.5 + dx / 4) * cw);
    const y = snap(margin + (Math.floor(position / cols) + 0.5 + dy / 4) * ch);
    const gx = Math.max(size/2, Math.min(w-size/2,x));
    const gy = Math.max(size/2, Math.min(h-size/2,y));
    drawGhost(gx, gy, size, progress.active, collisionDirection ? hurtFace : -1);
    if (carrying) {
      // A collected chest rides at the player's side until the flag or a wall.
      // Its tile is drawn five art pixels down and right of the player's.
      ctx.drawImage(item('carried'),Math.round(gx-size/2)+5*pixel,Math.round(gy-size/2)+5*pixel,size,size);
    }
  }
}
// Size the canvas in device pixels so nothing is stretched on a dense screen.
const watcher=new ResizeObserver(entries=>{
  const exact=entries[0].devicePixelContentBoxSize?.[0];
  const ratio=window.devicePixelRatio||1;
  board.width=exact ? exact.inlineSize : Math.round(board.clientWidth*ratio);
  board.height=exact ? exact.blockSize : Math.round(board.clientHeight*ratio);
  draw();
});
try { watcher.observe(board,{box:'device-pixel-content-box'}); } catch { watcher.observe(board); }

function stat(id,label,art){
  const el=$(id);
  if(el.title===label) return;
  el.title=label;
  el.setAttribute('role','img');
  el.setAttribute('aria-label',label);
  el.replaceChildren(art());
}

function update(){
  if(!maze) return;
  updateHint();
  $('unlock').hidden=!locked().length;
  $('chest').hidden=won || !locked().length;
  $('lock').hidden=progress.owned.length<2;
  $('cargo').textContent=won||chest===null?'':carrying?'Chest collected! Reach the flag.':'Find the gold chest. Avoid every wall.';
  const change=$('switch');
  change.title='Avatar · '+names[displayedPlayer()];
  change.setAttribute('aria-label',change.title);
  const portrait=change.querySelector('canvas').getContext('2d');
  portrait.clearRect(0,0,16,16);
  portrait.drawImage(ghostTile(displayedPlayer()),0,0);
  const steps = maze.solution.length - 1;
  const difficulty=difficultyFor(steps);
  stat('difficulty',difficulty+' · '+steps+' steps on the shortest path',()=>{
    const filled={EASY:1,MED:2,HARD:3}[difficulty];
    const dots=[0,1,2].map(i=>i<filled
      ? ['01110','11111','11111','11111','01110']
      : ['01110','10001','10001','10001','01110']);
    return bitmap(dots[0].map((_,row)=>dots.map(dot=>dot[row]).join('0')));
  });
  const key=keyNames[keyIndex];
  stat('key-name',key+' major',()=>pixelText('♪'+key));
  checkVision();
  $('pad').parentElement.hidden = won;
  const counter=$('attempt');
  const previous=Number(counter.dataset.value);
  stat('attempt','Try '+attempt,()=>pixelText(String(attempt),5));
  counter.dataset.value=attempt;
  if(attempt>previous && !matchMedia('(prefers-reduced-motion: reduce)').matches){
    counter.lastElementChild.animate([
      {transform:'translateY(0)'},
      {transform:'translateY(-4px) scale(1.08)',offset:0.4},
      {transform:'translateY(0)'}
    ],{duration:240,easing:'ease-out'});
  }
  $('win').hidden=!won;draw();
}
function reset() {
  carrying=false;
  cancelIntro();
  clearTimeout(collisionTimer);
  collisionTimer = null;
  collisionDirection = null;
  resetVision();
  position = maze.start;
  trail.length = 1;
  trail[0] = maze.start;
  moves.length = 0;
  attempt++;
  update();
}
function startLevel() {
  hintReadyAt = 0;
  hintEndsAt = 0;
  themeIndex = (themeIndex + 1) % themes.length;
  applyTheme();
  stopPlayback();
  keyIndex = nextIndex(musicalKeys.length, keyIndex);
  maze = generate();
  attempt = 1;
  position = maze.start;
  trail.length = 1;
  trail[0] = maze.start;
  moves.length = 0;
  resetVision();
}
$('again').onclick=()=>{
  if(host.singleMaze) return host.onContinue?.();
  won=false;startLevel();update();
  playIntro();
  $('again').blur();
};
function move(dir){
  if (!maze || picker.open || reveal.open || won || collisionTimer !== null || host.paused?.()) return;
  hintButton.classList.remove('inviting');
  if (introPending || (audio && audio.currentTime < hintEndsAt)) cancelIntro();
  const {cols,rows,walls}=maze;
  const [dx,dy]=directions[dir];
  // Report every input before the collision animation or a possible character unlock.
  const hit=Boolean(walls[position]&(1<<dir));
  const next=hit ? position : position+dx+dy*cols;
  const routeProgress=Math.max(0,maze.solution.indexOf(next))/(maze.solution.length-1);
  const event={dir,hit,tries:attempt+Number(hit),player:progress.active,routeProgress};
  if(attempt===1 && !moves.length) host.onStart?.(event);
  if(hit) host.onAttempt?.(event);
  host.onProgress?.(event);
  if(walls[position]&(1<<dir)){
    collisionDirection = directions[dir];
    // Each try ends in one hit, so the tries count the hits in this maze.
    const step = Math.floor((attempt-1)/hitsPerFace);
    if (step<hurtFaces) hurtFace = step;
    // Past the last face: any face, but never the same one twice running.
    else hurtFace = (hurtFace+1+Math.floor(Math.random()*(hurtFaces-1)))%hurtFaces;
    collisionTimer=setTimeout(reset,600);
    draw();
    if (vibration) navigator.vibrate(20);
    tone(330, 0);
    tone(196, 0.075);
    $('message').textContent = 'Wall hit. Returning to start for attempt ' + (attempt + 1);
    return;
  }
  position+=dx+dy*cols;
  trail.push(position);
  moves.push({cell: position, dir});
  playMove(dir);
  if(position===chest) carrying=true;
  if(position===maze.finish){
    finisher=progress.active;
    progress.pending=carrying;
    // Count completed games, even when the player leaves the chest behind.
    if(host.chestLevel===undefined)
      progress.remaining=progress.remaining===1 ? chestInterval : progress.remaining-1;
    progress.cleared=true;
    save();
    playVictory();
    won=true;$('message').textContent='Maze clear!'
    try { host.onWin?.({player:finisher,tries:attempt,moves:moves.length,shortest:maze.solution.length-1,chest:carrying}); } catch {}
  }
  update();
  if(!(progress.pending && unlock()) && won) $('again').focus();
}
// Chrome can suppress click after a small finger movement. Use the original
// contact point on release, and leave mouse and keyboard activation native.
function bindTap(element, activate) {
  let start = null;
  element.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') start = event.isPrimary ? event : null;
  });
  element.addEventListener('pointercancel', () => { start = null; });
  function checkDistance(event) {
    if (start && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 24)
      start = null;
  }
  element.addEventListener('pointermove', checkDistance);
  element.addEventListener('pointerup', event => {
    if (event.pointerId !== start?.pointerId) return;
    checkDistance(event);
    const tap = start;
    start = null;
    if (tap) activate(tap);
  });
  element.addEventListener('click', event => {
    if (event.pointerType !== 'touch' && !event.sourceCapabilities?.firesTouchEvents)
      activate(event);
  });
}
bindTap(board, event => {
  if (!maze) return;
  if (won) {
    board.dispatchEvent(new Event('solvedtap'));
    return;
  }
  const {cols} = maze;
  const bounds = board.getBoundingClientRect();
  const x = (event.clientX - bounds.left) * board.width / bounds.width - inset;
  const y = (event.clientY - bounds.top) * board.height / bounds.height - inset;
  const dx = x - (margin + (position % cols + 0.5) * cellSize);
  const dy = y - (margin + (Math.floor(position / cols) + 0.5) * cellSize);
  // Ignore the player's own cell. Split the rest of the board along the diagonals.
  if (Math.max(Math.abs(dx), Math.abs(dy)) < cellSize / 2) return;
  if (Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 3 : 1);
  else move(dy < 0 ? 0 : 2);
});

for (const button of moveButtons) {
  bindTap(button, () => move(Number(button.dataset.dir)));
}

const keys={arrowup:0,w:0,arrowright:1,d:1,arrowdown:2,s:2,arrowleft:3,a:3};
window.addEventListener('keydown',e=>{
  if (picker.open || reveal.open || host.paused?.()) return;
  const dir=keys[e.key.toLowerCase()];if(dir===undefined||e.ctrlKey||e.metaKey||e.altKey)return;
  e.preventDefault();if(e.repeat)return;move(dir);
});

// Begin the game. Every option is optional:
//   seed     a whole number. Maze n of the visit is made from seed + n, the
//            same for every player. Left out, mazes are random.
//   storage  {load, save, clear} for the player's progress. Each may return a
//            promise. Left out, progress is kept in this browser.
//   onWin    called with {tries, moves, shortest, chest} when a maze is cleared.
// initialState holds tries and the current path as direction numbers.
// A saved win restores the revealed board without awarding another finish.
// onProgress reports accepted moves, including collisions, before any animation.
export async function start({seed,storage,onWin,initialState,singleMaze=false,chestLevel,
  debugControls=true,robotBeep=false,onStart,onAttempt,onProgress,onContinue,paused}={}) {
  Object.assign(host,{singleMaze,chestLevel,robotBeep,onStart,onAttempt,onProgress,onContinue,paused});
  if(debugControls){
    let taps=0;
    // On narrow screens the stats remain visible when the title is hidden.
    document.querySelector('.status').onclick=event=>{
      if(event.target.closest('button')) return;
      if(++taps===10){
        $('tools').hidden=false;
        document.querySelector('.debug-bar').hidden=false;
      }
    };
  } else {
    for(const id of ['debug','bump','chest','lock','unlock']) $(id).disabled=true;
  }
  if(singleMaze){
    $('wipe').hidden=true;
    $('again').setAttribute('aria-label','Results');
    $('again').replaceChildren(pixelText('Results'));
  }
  if (seed !== undefined) {
    host.seed = Number(seed) >>> 0;
    themeIndex = themeIndexFor(host.seed);
    applyTheme();
  }
  if (storage) host.storage = storage;
  if (onWin) host.onWin = onWin;
  try { Object.assign(progress,await host.storage.load()); } catch {}
  // Older saves used a random countdown of up to five games.
  progress.remaining=progress.cleared ? Math.min(progress.remaining,chestInterval) : 2;
  await sheetReady;
  mazeCount = 0;
  maze = generate();
  save();
  position = maze.start;
  trail[0] = maze.start;
  if(initialState){
    attempt=initialState.tries || 1;
    for(const dir of initialState.path || []){
      if(!directions[dir] || maze.walls[position]&(1<<dir)) break;
      const [dx,dy]=directions[dir];
      position+=dx+dy*maze.cols;
      trail.push(position);
      moves.push({cell:position,dir});
      if(position===chest) carrying=true;
      if(position===maze.eyeCell) usedVision=true;
    }
    won=Boolean(initialState.won && position===maze.finish);
    if(won) finisher=Object.hasOwn(names,initialState.player) ? initialState.player : progress.active;
  }
  updateCredit();
  hintReadyAt = 0;
  // Wait until the control is visible, including games loaded below the fold.
  if (!won && attempt === 1 && !moves.length) {
    hintButton.classList.add('inviting');
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.intersectionRatio >= 0.5)) return;
      observer.disconnect();
      hintButton.classList.add('in-view');
    }, {threshold: 0.5});
    observer.observe(hintButton);
  }
  update();
  // Opening a page is silent, even when restoring an unlock.
  if(progress.pending) unlock(false);
}
