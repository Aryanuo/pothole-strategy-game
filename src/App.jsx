import { initializeApp } from 'firebase/app';
import { getAnalytics, logEvent } from "firebase/analytics";
import React, { useState, useEffect } from 'react';
// import { initializeApp } from 'firebase/app';
import { 
  getFirestore, doc, setDoc, updateDoc, onSnapshot, 
  runTransaction 
} from 'firebase/firestore';
import { 
  getAuth, signInAnonymously, onAuthStateChanged 
} from 'firebase/auth';
import { 
  Trophy, Users, Info, Copy, Check, UserPlus, MousePointer2, Lock, User, Ban
} from 'lucide-react';

// --- Firebase Configuration ---
const firebaseConfig = {

  apiKey: "AIzaSyDESarMldWL2C7FTP1JmsiF0mhTRTI4iaM",

  authDomain: "pothole-the-gaddha.firebaseapp.com",

  projectId: "pothole-the-gaddha",

  storageBucket: "pothole-the-gaddha.firebasestorage.app",

  messagingSenderId: "515747831631",

  appId: "1:515747831631:web:5ea3520c32d41affcaef3a",

  measurementId: "G-EE8Q8ES78X"

};

const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = "pothole-the-gaddha";

// --- Constants ---
const MAX_PLAYERS = 4;
const TOTAL_ROUNDS = 5;
const WINNING_SCORE = 6;
const INITIAL_PICK_COUNT = 5;
const GRID_NUMBERS = Array.from({ length: 20 }, (_, i) => i + 1);

// --- Helper Components ---
const Card = ({ children, className = "" }) => (
  <div className={`bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-6 ${className}`}>
    {children}
  </div>
);

const Button = ({ children, onClick, disabled, variant = "primary", className = "" }) => {
  const variants = {
    primary: "bg-indigo-600 hover:bg-indigo-500 text-white",
    secondary: "bg-slate-700 hover:bg-slate-600 text-slate-200",
    danger: "bg-rose-600 hover:bg-rose-500 text-white",
    accent: "bg-amber-500 hover:bg-amber-400 text-slate-900 font-bold",
    outline: "border-2 border-indigo-500 text-indigo-400 hover:bg-indigo-500/10"
  };
  return (
    <button 
      onClick={onClick} 
      disabled={disabled}
      className={`px-4 py-2 rounded-lg transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 ${variants[variant]} ${className}`}
    >
      {children}
    </button>
  );
};

const NumberGrid = ({ selected, onToggle, disabledNumbers = [], maxPicks, isSubmitted }) => {
  return (
    <div className="grid grid-cols-5 gap-2 w-full max-w-sm mx-auto">
      {GRID_NUMBERS.map((num) => {
        const isSelected = selected.includes(num);
        const isDisabled = disabledNumbers.includes(num);
        const reachedMax = selected.length >= maxPicks && !isSelected;
        return (
          <button
            key={num}
            disabled={isSubmitted || isDisabled || (reachedMax && !isSelected)}
            onClick={() => onToggle(num)}
            className={`h-12 w-full rounded-lg font-bold text-lg transition-all flex items-center justify-center relative
              ${isSelected ? 'bg-indigo-500 text-white ring-2 ring-indigo-300 scale-105 shadow-lg' : 
                isDisabled ? 'bg-slate-800 text-slate-600 opacity-40 cursor-not-allowed' : 
                'bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700'}`}
          >
            {num}
            {isDisabled && <div className="absolute inset-0 flex items-center justify-center"><Lock size={14} className="opacity-40" /></div>}
          </button>
        );
      })}
    </div>
  );
};

export default function App() {
  const [user, setUser] = useState(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [playerName, setPlayerName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [game, setGame] = useState(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const [selectedNumbers, setSelectedNumbers] = useState([]);
  const [selectedMode, setSelectedMode] = useState("Aggressive");
  const [scoutQuestion, setScoutQuestion] = useState("count_even");

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      if (u) {
        setUser(u);
        setLoadingAuth(false);
      } else {
        signInAnonymously(auth).catch(() => setError("Authentication failed."));
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user || !roomCode) return;
    const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'rooms', roomCode);
    const unsubscribe = onSnapshot(roomRef, (docSnap) => {
      if (docSnap.exists()) setGame(docSnap.data());
      else { setGame(null); setRoomCode(""); }
    }, () => setError("Sync error."));
    return () => unsubscribe();
  }, [user, roomCode]);

  useEffect(() => {
    setSelectedNumbers([]);
    setError("");
    // If user tries to pick Scout mode but already used it, reset to Aggressive
    const me = game?.players.find(p => p.id === user?.uid);
    if (selectedMode === "Scout" && me?.scoutUsed) {
        setSelectedMode("Aggressive");
    }
  }, [selectedMode, game?.round]);

  const createRoom = async () => {
    if (!user) return;
    if (!playerName.trim()) { setError("Please enter your name first!"); return; }
    
    const newCode = Math.random().toString(36).substring(2, 8).toUpperCase();
    const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'rooms', newCode);
    const initialGame = {
      code: newCode,
      hostId: user.uid,
      players: [{ id: user.uid, name: playerName.trim(), score: 0, scoutUsed: false }],
      status: 'LOBBY',
      potholes: [],
      submissions: {},
      round: 0,
      roundLog: [],
      winner: null
    };
    await setDoc(roomRef, initialGame);
    setRoomCode(newCode);
  };

  const joinRoom = async (code) => {
    if (!user || !code) return;
    if (!playerName.trim()) { setError("Please enter your name first!"); return; }
    
    const targetCode = code.toUpperCase();
    const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'rooms', targetCode);
    try {
      await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(roomRef);
        if (!snap.exists()) throw new Error("Room not found");
        const data = snap.data();
        
        const isAlreadyIn = data.players.some(p => p.id === user.uid);
        if (!isAlreadyIn) {
          if (data.players.length >= MAX_PLAYERS) throw new Error("Room is full");
          const newPlayers = [...data.players, { id: user.uid, name: playerName.trim(), score: 0, scoutUsed: false }];
          transaction.update(roomRef, { players: newPlayers });
        }
      });
      setRoomCode(targetCode);
    } catch (err) { setError(err.message); }
  };

  const addBotPlayer = async () => {
    if (!game) return;
    const botId = `bot_${Math.random().toString(36).substr(2, 5)}`;
    const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'rooms', roomCode);
    await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(roomRef);
      const data = snap.data();
      const newPlayers = [...data.players, { id: botId, name: `Bot ${botId.slice(4)}`, score: 0, scoutUsed: false, isBot: true }];
      transaction.update(roomRef, { players: newPlayers });
    });
  };

  useEffect(() => {
    if (!game || !isHost) return;
    const handleBotActions = async () => {
      const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'rooms', roomCode);
      const bots = game.players.filter(p => p.isBot);
      for (const bot of bots) {
        if (game.submissions[bot.id]) continue;
        if (game.status === 'SETUP') {
          const botPicks = [...GRID_NUMBERS].sort(() => 0.5 - Math.random()).slice(0, 5);
          await updateDoc(roomRef, { [`submissions.${bot.id}`]: botPicks });
        } else if (game.status === 'PLAYING') {
          const lastMove = game.roundLog.find(l => l.playerId === bot.id && l.round === game.round - 1);
          const forbidden = lastMove ? lastMove.picks : [];
          
          // Bots only use Scout if they haven't yet and it's early
          let mode = Math.random() > 0.3 ? 'Aggressive' : 'Conservative';
          if (!bot.scoutUsed && game.round < 3 && Math.random() > 0.7) mode = 'Scout';

          const count = mode === 'Aggressive' ? 4 : 2;
          const available = GRID_NUMBERS.filter(n => !forbidden.includes(n));
          const botPicks = mode === 'Scout' ? [] : available.sort(() => 0.5 - Math.random()).slice(0, count);
          
          await updateDoc(roomRef, { [`submissions.${bot.id}`]: { mode, picks: botPicks, scout: "count_even", timestamp: Date.now() } });
        }
      }
    };
    const timer = setTimeout(handleBotActions, 1500);
    return () => clearTimeout(timer);
  }, [game?.status, game?.submissions, game?.players]);

const startGame = async () => {
  // 1. Log the event to Firebase Analytics
  logEvent(analytics, 'level_start', {
    level_name: 'Gaddha Main Game',
    player_count: game.players.length,
    room_id: roomCode
  });

  // 2. Your existing logic to update the database
  const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'rooms', roomCode);
  await updateDoc(roomRef, { status: 'SETUP', submissions: {} });
};

  const handleToggleNumber = (num) => {
    setSelectedNumbers(prev => 
      prev.includes(num) ? prev.filter(n => n !== num) : [...prev, num]
    );
  };

  const submitInitialPicks = async () => {
    if (selectedNumbers.length !== INITIAL_PICK_COUNT) {
      setError(`Pick exactly ${INITIAL_PICK_COUNT} numbers`);
      return;
    }
    const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'rooms', roomCode);
    await updateDoc(roomRef, { [`submissions.${user.uid}`]: selectedNumbers });
  };

  useEffect(() => {
    if (game?.status === 'SETUP' && Object.keys(game.submissions).length === game.players.length) {
      const allNums = Object.values(game.submissions).flat();
      const freq = {};
      allNums.forEach(n => freq[n] = (freq[n] || 0) + 1);
      const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1] || Math.random() - 0.5);
      const chosenPotholes = sorted.slice(0, 5).map(e => parseInt(e[0]));
      const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'rooms', roomCode);
      updateDoc(roomRef, { potholes: chosenPotholes, status: 'PLAYING', round: 1, submissions: {} });
    }
  }, [game]);

  const submitTurn = async () => {
    const me = game?.players.find(p => p.id === user.uid);
    
    // 1. Validation for Scout usage
    if (selectedMode === "Scout" && me?.scoutUsed) {
        setError("You can only use Scout once per game.");
        return;
    }

    // 2. Validation for Number counts + Analytics for Mode selection
    if (selectedMode !== "Scout") {
      const req = selectedMode === "Aggressive" ? 4 : 2;
      if (selectedNumbers.length !== req) { 
        setError(`Select ${req} numbers`); 
        return; 
      }
      
      // LOG: Track playstyle (Aggressive vs Conservative)
      logEvent(analytics, 'select_content', {
        content_type: 'play_mode',
        item_id: selectedMode
      });
    } else {
      // LOG: Track Scout usage and which question is most popular
      logEvent(analytics, 'use_item', {
        item_name: 'Scout Powerup',
        item_id: scoutQuestion
      });
    }

    // 3. Update the Database
    const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'rooms', roomCode);
    await updateDoc(roomRef, { 
      [`submissions.${user.uid}`]: { 
        mode: selectedMode, 
        picks: selectedNumbers, 
        scout: scoutQuestion, 
        timestamp: Date.now() 
      } 
    });
  };

  useEffect(() => {
    if (game?.status === 'PLAYING' && Object.keys(game.submissions).length === game.players.length) {
      processRound();
    }
  }, [game?.submissions]);

  const processRound = async () => {
    const roomRef = doc(db, 'artifacts', appId, 'public', 'data', 'rooms', roomCode);
    const newLog = [...game.roundLog];
    const newPlayers = [...game.players];
    let roundWinner = null;
    
    // Sort submissions by timestamp to resolve immediate wins
    const sortedSubmissions = Object.entries(game.submissions).sort((a, b) => a[1].timestamp - b[1].timestamp);

    for (const [pId, move] of sortedSubmissions) {
      const pIdx = newPlayers.findIndex(p => p.id === pId);
      let dmg = 0; let scoutRes = null;
      
      if (move.mode === 'Scout') {
        newPlayers[pIdx].scoutUsed = true;
        const p = game.potholes;
        if (move.scout === 'count_even') scoutRes = p.filter(n => n % 2 === 0).length;
        else if (move.scout === 'count_odd') scoutRes = p.filter(n => n % 2 !== 0).length;
        else if (move.scout === 'range_low') scoutRes = p.filter(n => n <= 10).length;
        else if (move.scout === 'range_high') scoutRes = p.filter(n => n > 10).length;
      } else {
        const hits = move.picks.filter(n => game.potholes.includes(n)).length;
        // Aggressive gets bonus (+1) only if hits >= 2
        dmg = move.mode === 'Aggressive' ? (hits + (hits >= 2 ? 1 : 0)) : hits;
      }
      
      newPlayers[pIdx].score += dmg;
      newLog.push({ round: game.round, playerId: pId, mode: move.mode, picks: move.picks, damage: dmg, scoutResult: scoutRes });
      
      // Winning Condition: Exactly 6
      if (newPlayers[pIdx].score === WINNING_SCORE && !roundWinner) {
          roundWinner = newPlayers[pIdx];
      }
    }

    const nextRound = game.round + 1;
    let nextStatus = 'PLAYING';
    
    if (roundWinner || nextRound > TOTAL_ROUNDS) {
        nextStatus = 'FINISHED';
        // If no one hit exactly 6 after 5 rounds, determine winner by closeness
        if (!roundWinner) {
            const sortedRank = [...newPlayers].sort((a, b) => {
                const distA = Math.abs(WINNING_SCORE - a.score);
                const distB = Math.abs(WINNING_SCORE - b.score);
                if (distA !== distB) return distA - distB;
                return b.score - a.score; // Tie-breaker: Higher score[cite: 4]
            });
            roundWinner = sortedRank[0];
        }
        logEvent(analytics, 'level_end', {
        level_name: 'Gaddha Main Game',
        success: !!roundWinner,
        winner_type: roundWinner?.isBot ? 'bot' : 'human'
      });
    }

    await updateDoc(roomRef, { 
        players: newPlayers, 
        roundLog: newLog, 
        round: nextRound, 
        submissions: {}, 
        status: nextStatus, 
        winner: roundWinner || null 
    });
  };

  const isHost = game?.hostId === user?.uid;
  const me = game?.players.find(p => p.id === user?.uid);
  const lastMoveForMe = user ? game?.roundLog.find(l => l.playerId === user.uid && l.round === game.round - 1) : null;
  const forbiddenNumbers = lastMoveForMe ? lastMoveForMe.picks : [];
  const maxAllowedPicks = game?.status === 'SETUP' ? 5 : (selectedMode === 'Aggressive' ? 4 : 2);
  const mySubmission = user ? game?.submissions[user.uid] : null;

  if (loadingAuth) return <div className="min-h-screen bg-slate-950 flex items-center justify-center text-indigo-400">Authenticating...</div>;

  if (!roomCode) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 p-6 flex flex-col items-center justify-center">
        <div className="max-w-md w-full space-y-8">
          <div className="text-center">
            <h1 className="text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-amber-400 italic">GADDHA</h1>
            <p className="text-slate-400 mt-2 uppercase tracking-widest text-sm font-bold">The Strategic Pothole Game</p>
          </div>
          
          <Card className="space-y-6">
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-500 uppercase px-1">Your Name</label>
              <div className="relative">
                <User size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input 
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-10 pr-4 py-2 text-slate-100 focus:ring-2 focus:ring-indigo-500 outline-none transition-all" 
                  placeholder="Enter Name" 
                  value={playerName} 
                  onChange={e => { setPlayerName(e.target.value); setError(""); }} 
                />
              </div>
            </div>

            <Button onClick={createRoom} className="w-full py-4 text-lg" disabled={!playerName.trim()}>Create New Room</Button>
            
            <div className="relative py-2">
              <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-700"></div></div>
              <div className="relative flex justify-center text-xs uppercase"><span className="bg-slate-900 px-2 text-slate-500 font-bold">OR JOIN</span></div>
            </div>

            <div className="flex gap-2">
              <input 
                className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-4 py-2 text-slate-100 uppercase" 
                placeholder="Room Code" 
                onChange={e => { setError(""); if(e.target.value.length === 6) joinRoom(e.target.value); }} 
              />
            </div>
            {error && <p className="text-rose-500 text-sm text-center font-bold">{error}</p>}
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col lg:flex-row">
      <div className="w-full lg:w-80 bg-slate-900 border-r border-slate-800 p-6 flex flex-col gap-6">
        <h2 className="text-2xl font-bold text-indigo-400 italic flex justify-between">
          Room: {roomCode}
          <Button variant="secondary" className="p-1" onClick={() => { navigator.clipboard.writeText(roomCode); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
            {copied ? <Check size={16}/> : <Copy size={16}/>}
          </Button>
        </h2>

        <div className="space-y-2">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-widest">Players ({game?.players.length}/4)</p>
          {game?.players.map(p => (
            <div key={p.id} className={`flex items-center justify-between p-3 rounded-lg border ${p.id === user.uid ? 'bg-indigo-500/10 border-indigo-500/50' : 'bg-slate-800 border-slate-700'}`}>
               <div className="flex flex-col">
                  <span className="font-medium truncate">{p.id === user.uid ? 'YOU' : p.name} {p.isBot && '(Bot)'}</span>
                  {p.scoutUsed && <span className="text-[10px] text-amber-500 font-bold uppercase">Scout Used</span>}
               </div>
               <span className="text-amber-400 font-black text-xl">{p.score}</span>
            </div>
          ))}
          {isHost && game?.players.length < MAX_PLAYERS && game?.status === 'LOBBY' && (
            <Button variant="outline" className="w-full mt-2 border-dashed border-slate-600 text-slate-500" onClick={addBotPlayer}>
              <UserPlus size={16}/> Add Bot Player
            </Button>
          )}
        </div>
        <Button variant="danger" className="mt-auto" onClick={() => { setRoomCode(""); setGame(null); }}>Exit Room</Button>
      </div>

      <main className="flex-1 p-6 lg:p-10 overflow-y-auto">
        {game?.status === 'LOBBY' && (
          <div className="h-full flex flex-col items-center justify-center space-y-6">
            <Users size={64} className="text-slate-800" />
            <h2 className="text-3xl font-bold">Waiting for players...</h2>
            {isHost && game.players.length >= 2 ? (
              <Button onClick={startGame} className="px-12 py-3 text-xl">START GAME</Button>
            ) : <p className="text-slate-500 italic">Need at least 2 players to start.</p>}
          </div>
        )}

        {game?.status === 'SETUP' && (
          <div className="max-w-xl mx-auto space-y-8">
            <div className="text-center space-y-2">
              <h2 className="text-3xl font-bold">Phase 0: Gaddha Planting</h2>
              <p className="text-slate-400">Select 5 numbers to hide as potholes.</p>
            </div>
            <Card className="space-y-6">
              <NumberGrid selected={selectedNumbers} onToggle={handleToggleNumber} maxPicks={5} isSubmitted={!!mySubmission} />
              <Button onClick={submitInitialPicks} className="w-full" disabled={selectedNumbers.length !== 5 || !!mySubmission}>
                {mySubmission ? "Locked In" : "Confirm Picks"}
              </Button>
              {error && <p className="text-rose-500 text-sm text-center">{error}</p>}
            </Card>
          </div>
        )}

        {game?.status === 'PLAYING' && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
            <div className="space-y-6">
              <div className="flex justify-between items-end">
                <h2 className="text-4xl font-black italic">Round {game.round}</h2>
                <div className="text-indigo-400 text-sm font-bold bg-indigo-500/10 px-3 py-1 rounded-full border border-indigo-500/20">
                  {selectedMode} Mode
                </div>
              </div>

              <Card className="space-y-6 border-indigo-500/30">
                <div className="flex gap-2 p-1 bg-slate-800 rounded-xl">
                   {['Aggressive', 'Conservative', 'Scout'].map(m => {
                     const isScoutDisabled = m === 'Scout' && me?.scoutUsed;
                     return (
                        <button 
                            key={m} 
                            disabled={isScoutDisabled}
                            onClick={() => setSelectedMode(m)} 
                            className={`flex-1 py-2 rounded-lg font-bold transition-all flex items-center justify-center gap-1 ${selectedMode === m ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-300'} ${isScoutDisabled ? 'opacity-30 cursor-not-allowed' : ''}`}
                        >
                            {isScoutDisabled && <Ban size={12}/>}
                            {m}
                        </button>
                     );
                   })}
                </div>

                {selectedMode === 'Scout' ? (
                  <div className="space-y-4">
                    <p className="text-sm text-slate-400">Gather intel on pothole locations. (Available once per game)[cite: 4]</p>
                    <select className="w-full bg-slate-800 border border-slate-700 rounded-lg p-3 text-slate-100" value={scoutQuestion} onChange={e => setScoutQuestion(e.target.value)}>
                      <option value="count_even">How many potholes are Even?</option>
                      <option value="count_odd">How many potholes are Odd?</option>
                      <option value="range_low">How many potholes are 1-10?</option>
                      <option value="range_high">How many potholes are 11-20?</option>
                    </select>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[10px] text-slate-500 uppercase font-bold text-center">Cannot pick the same numbers as last round[cite: 4]</p>
                    <NumberGrid selected={selectedNumbers} onToggle={handleToggleNumber} disabledNumbers={forbiddenNumbers} maxPicks={maxAllowedPicks} isSubmitted={!!mySubmission} />
                  </div>
                )}

                <Button className="w-full py-4 text-xl font-bold" onClick={submitTurn} disabled={!!mySubmission}>
                  {mySubmission ? "Waiting for others..." : "Commit Move"}
                </Button>
                {error && <p className="text-rose-500 text-sm text-center font-bold">{error}</p>}
              </Card>
            </div>

            <div className="space-y-4">
               <h3 className="text-slate-500 font-bold uppercase text-xs">Recent Activity</h3>
               <div className="space-y-2 h-[500px] overflow-y-auto pr-2 custom-scrollbar">
                  {game.roundLog.slice().reverse().map((log, i) => (
                    <div key={i} className="bg-slate-900 border border-slate-800 p-4 rounded-xl flex justify-between items-center">
                      <div>
                        <div className="text-xs font-bold text-slate-500">Round {log.round}</div>
                        <div className="font-bold text-indigo-400">{game.players.find(p => p.id === log.playerId)?.name}</div>
                        <div className="text-[10px] text-slate-600">{log.mode}</div>
                      </div>
                      <div className="text-right">
                        {log.scoutResult !== null ? <div className="text-amber-500 font-bold">Result: {log.scoutResult}</div> : <div className="text-2xl font-black text-rose-400">+{log.damage}</div>}
                      </div>
                    </div>
                  ))}
               </div>
            </div>
          </div>
        )}

        {game?.status === 'FINISHED' && (
          <div className="max-w-md mx-auto text-center space-y-8 py-10">
             <Trophy size={80} className="mx-auto text-amber-500 animate-bounce" />
             <div>
                <h2 className="text-5xl font-black italic">GAME OVER</h2>
                <p className="text-indigo-400 font-bold mt-2">WINNER: {game.winner?.name}</p>
             </div>

             <div className="space-y-2">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-widest text-left">Final Standings</p>
                {[...game.players].sort((a,b) => {
                    const distA = Math.abs(6 - a.score);
                    const distB = Math.abs(6 - b.score);
                    if (distA !== distB) return distA - distB;
                    return b.score - a.score;
                }).map((p, i) => (
                    <div key={p.id} className={`flex justify-between items-center p-4 rounded-xl border ${p.id === game.winner?.id ? 'bg-indigo-500/20 border-indigo-500' : 'bg-slate-900 border-slate-800'}`}>
                        <span className="font-bold">{i + 1}. {p.name}</span>
                        <span className="font-black text-xl text-amber-400">{p.score}</span>
                    </div>
                ))}
             </div>

             <Button onClick={() => window.location.reload()} className="w-full py-4 text-xl">New Game</Button>
          </div>
        )}
      </main>
      <style>{`.custom-scrollbar::-webkit-scrollbar { width: 4px; } .custom-scrollbar::-webkit-scrollbar-thumb { background: #334155; border-radius: 10px; }`}</style>
    </div>
  );
}