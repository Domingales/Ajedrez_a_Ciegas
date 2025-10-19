let token = localStorage.getItem('lichess_token') || '';
let gameId = null;
let color = 'white';
const statusEl = document.getElementById('status');
const tokenInput = document.getElementById('tokenInput');
const saveTokenBtn = document.getElementById('saveTokenBtn');

if(token) tokenInput.value = token;

saveTokenBtn.onclick = () => {
  token = tokenInput.value.trim();
  if(!token) return alert('Ingresa un token válido.');
  localStorage.setItem('lichess_token', token);
  alert('Token guardado localmente.');
  startVoice(); // iniciar automáticamente al guardar
};

// --- TTS ---
function speak(text){
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'es-ES';
  speechSynthesis.speak(u);
}

// --- Obtener partida activa y color ---
async function getCurrentGame(){
  try{
    const res = await fetch('https://lichess.org/api/account/playing',{
      headers:{ Authorization:`Bearer ${token}` }
    });
    const data = await res.json();
    if(!data.nowPlaying || data.nowPlaying.length===0){
      statusEl.textContent = 'No tienes partidas activas.';
      speak('No tienes partidas activas.');
      return false;
    }
    gameId = data.nowPlaying[0].gameId;
    color = data.nowPlaying[0].color;
    statusEl.textContent = `Partida detectada: ${gameId} | Juegas con ${color}`;
    speak(`Partida detectada. Juegas con ${color}`);
    return true;
  }catch(e){
    console.error(e);
    statusEl.textContent = 'Error al obtener partida.';
    speak('Error al obtener partida.');
    return false;
  }
}

// --- Enviar jugada ---
async function sendMove(move){
  if(!gameId) { speak('No hay partida activa'); return; }
  try{
    const res = await fetch(`https://lichess.org/api/board/game/${gameId}/move/${move}`,{
      method:'POST',
      headers:{ Authorization:`Bearer ${token}` }
    });
    if(res.ok){
      speak(`Jugada ${move} enviada`);
    }else{
      speak('Movimiento inválido o error de conexión');
    }
  }catch(e){ speak('Error al enviar movimiento'); console.error(e);}
}

// --- Parsear voz a UCI ---
function parseSpanishMoveToUci(text){
  const nums = {uno:"1",dos:"2",tres:"3",cuatro:"4",cinco:"5",seis:"6",siete:"7",ocho:"8"};
  text = text.toLowerCase().replace(/ a /g," ").replace(/ por /g,"");
  const parts = text.split(/\s+/);
  let coords = [];
  for(let i=0;i<parts.length-1;i++){
    if(/[a-h]/.test(parts[i][0]) && (/[1-8]/.test(parts[i+1]) || nums[parts[i+1]])){
      const f = parts[i][0];
      const n = nums[parts[i+1]] || parts[i+1];
      coords.push(f+n);
    }
  }
  return coords.length>=2 ? coords[0]+coords[1] : null;
}

// --- Confirmación por voz ---
function confirmMove(move){
  return new Promise((resolve)=>{
    speak(`¿Confirmas ${move}?`);
    const recognition = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
    recognition.lang='es-ES';
    recognition.continuous=false;
    recognition.onresult=(event)=>{
      const text = event.results[0][0].transcript.toLowerCase();
      recognition.stop();
      if(text.includes('sí')||text.includes('si')||text.includes('afirmativo')) resolve(true);
      else resolve(false);
    };
    recognition.onerror=(e)=>{console.error(e); resolve(false);}
    recognition.start();
  });
}

// --- Escuchar movimientos del rival ---
let lastMove = '';
async function streamOpponentMoves(){
  if(!gameId) return;
  try{
    const res = await fetch(`https://lichess.org/api/board/game/stream/${gameId}`,{
      headers:{ Authorization:`Bearer ${token}` }
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer='';
    while(true){
      const {value,done}=await reader.read();
      if(done) break;
      buffer += decoder.decode(value,{stream:true});
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for(const line of lines){
        if(line.startsWith('data:')){
          try{
            const obj=JSON.parse(line.slice(5));
            if(obj.type==='gameFull'){
              if(obj.state.moves){
                const moves = obj.state.moves.split(' ');
                const last = moves[moves.length-1];
                if(last && last!==lastMove && ((color==='white' && moves.length%2===0) || (color==='black' && moves.length%2===1))){
                  lastMove=last;
                  speak(`Rival movió ${last}`);
                }
              }
            }
          }catch(e){console.error(e);}
        }
      }
    }
  }catch(e){console.error(e);}
}

// --- Iniciar reconocimiento de voz ---
async function startVoice(){
  if(!token) return alert('Guarda primero tu token');
  const ok = await getCurrentGame();
  if(!ok) return;
  streamOpponentMoves();
  const recognition = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
  recognition.lang='es-ES';
  recognition.continuous=true;
  recognition.onresult=async (event)=>{
    const text = event.results[event.results.length-1][0].transcript.trim().toLowerCase();
    statusEl.textContent = `Has dicho: "${text}"`;
    console.log('Reconocido:', text);
    const uci = parseSpanishMoveToUci(text);
    if(uci){
      const ok = await confirmMove(uci);
      if(ok) await sendMove(uci);
      else speak('Movimiento cancelado');
    }else{
      speak('No entendí la jugada');
    }
  };
  recognition.onerror=(e)=>{console.error('Error STT:',e);}
  recognition.start();
  speak('Reconocimiento de voz activado');
}

// --- Auto iniciar si token guardado ---
if(token) startVoice();
