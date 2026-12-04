import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  onAuthStateChanged, signOut, deleteUser
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, addDoc, collection, query, where,
  getDocs, updateDoc, deleteDoc, orderBy, serverTimestamp, runTransaction
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = (id) => document.getElementById(id);
const exerciseCatalog = [
  "Жим штанги лёжа","Жим гантелей лёжа","Жим гантелей на наклонной скамье",
  "Приседания со штангой","Жим ногами","Разгибание ног","Сгибание ног лёжа",
  "Становая тяга","Румынская тяга","Подтягивания","Тяга верхнего блока",
  "Тяга горизонтального блока","Тяга штанги в наклоне","Тяга гантели одной рукой",
  "Жим штанги стоя","Жим гантелей сидя","Махи гантелями в стороны",
  "Подъём штанги на бицепс","Сгибание рук на скамье Скотта","Молотки",
  "Разгибание рук на блоке","Французский жим","Отжимания на брусьях",
  "Подъём на носки","Планка","Скручивания","Гиперэкстензия","Ягодичный мост"
];
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
let currentUser = null, profile = null, workouts = [], friends = [], requests = [];
let authMode = "login", currentPage = "dashboard", monthCursor = new Date();
let timerSeconds = 90, timerRemaining = 90, timerInterval = null, timerRunning = false;
let workoutExercises = [], selectedFriend = null;

const usernameValid = (s) => /^[a-zA-Z0-9_]{3,20}$/.test(s);
const syntheticEmail = (s) => `${s.toLowerCase()}@gymlog.app`;
const dateKey = (d) => {
  const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,"0")}-${String(x.getDate()).padStart(2,"0")}`;
};
const fmtDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("ru-RU",{day:"numeric",month:"long",year:"numeric"});
const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const showNotice = (message, error=false) => { $("notice").textContent=message; $("notice").classList.remove("hidden","error"); if(error)$("notice").classList.add("error"); window.scrollTo({top:0,behavior:"smooth"}); };
const hideNotice = () => $("notice").classList.add("hidden");
const setPage = (page) => {
  currentPage=page;
  document.querySelectorAll(".page").forEach(el=>el.classList.toggle("hidden",el.id!==`page-${page}`));
  document.querySelectorAll(".nav-btn").forEach(el=>el.classList.toggle("active",el.dataset.page===page));
  const names={dashboard:["ТВОЯ АКТИВНОСТЬ","Обзор"],workout:["ЗАПИСЫВАЙ РЕЗУЛЬТАТЫ","Тренировка"],history:["ТВОЙ ПУТЬ","История"],calendar:["РЕГУЛЯРНОСТЬ","Календарь"],friends:["ВМЕСТЕ СИЛЬНЕЕ","Друзья"],notes:["ЛИЧНОЕ ПРОСТРАНСТВО","Заметки"]};
  $("pageEyebrow").textContent=names[page][0]; $("pageTitle").textContent=names[page][1];
  if(page==="dashboard")renderDashboard(); if(page==="history")renderHistory(); if(page==="calendar")renderCalendar(); if(page==="friends")loadFriendsPage(); if(page==="notes")loadNotes();
  hideNotice();
};
const showApp = (user, userProfile) => {
  currentUser=user; profile=userProfile;
  $("authView").classList.add("hidden"); $("appView").classList.remove("hidden");
  const name=profile.username; $("sidebarUsername").textContent=name; $("userAvatar").textContent=name[0].toUpperCase(); $("topAvatar").textContent=name[0].toUpperCase();
  $("todayLabel").textContent=new Date().toLocaleDateString("ru-RU",{weekday:"short",day:"numeric",month:"short"});
  $("workoutDate").value=dateKey(new Date());
};
const showAuth = () => { currentUser=null; profile=null; $("appView").classList.add("hidden"); $("authView").classList.remove("hidden"); clearInterval(timerInterval); timerInterval=null; timerRunning=false; };
const normalizeError = (e) => {
  const map={"auth/invalid-credential":"Неверное имя пользователя или пароль.","auth/email-already-in-use":"Это имя уже занято.","auth/weak-password":"Пароль слишком простой (нужно минимум 6 символов).","auth/invalid-email":"Имя пользователя содержит недопустимые символы.","auth/too-many-requests":"Слишком много попыток. Попробуй позже.","permission-denied":"Нет доступа к данным. Проверь правила Firestore.","failed-precondition":"Для запроса нужен индекс Firestore. Открой ссылку из ошибки в консоли."};
  return map[e.code] || e.message || "Неизвестная ошибка.";
};
$("authSwitch").addEventListener("click",()=>{authMode=authMode==="login"?"register":"login"; $("authTitle").textContent=authMode==="login"?"Войти в аккаунт":"Создать аккаунт"; $("authSubmit").textContent=authMode==="login"?"Войти":"Зарегистрироваться"; $("authSwitchText").textContent=authMode==="login"?"Нет аккаунта?":"Уже есть аккаунт?"; $("authSwitch").textContent=authMode==="login"?"Зарегистрироваться":"Войти"; $("authPassword").autocomplete=authMode==="login"?"current-password":"new-password";});
$("authForm").addEventListener("submit",async e=>{
  e.preventDefault(); const username=$("authUsername").value.trim(), password=$("authPassword").value;
  if(!usernameValid(username)){showNotice("Имя: 3–20 символов, только латинские буквы, цифры и _.",true);return;}
  $("authSubmit").disabled=true;
  try{
    if(authMode==="register"){
      const credential=await createUserWithEmailAndPassword(auth,syntheticEmail(username),password);
      try{
        const unameRef=doc(db,"usernames",username.toLowerCase());
        await runTransaction(db,async tx=>{const snap=await tx.get(unameRef);if(snap.exists())throw new Error("USERNAME_TAKEN");tx.set(unameRef,{uid:credential.user.uid,username:username.toLowerCase()});});
        const p={uid:credential.user.uid,username:username.toLowerCase(),visibility:"friends",createdAt:serverTimestamp()};
        await setDoc(doc(db,"users",credential.user.uid),p);
        profile={uid:credential.user.uid,username:username.toLowerCase(),visibility:"friends"};
      }catch(err){await deleteUser(credential.user);throw err;}
    }else{
      const credential=await signInWithEmailAndPassword(auth,syntheticEmail(username),password);
      const snap=await getDoc(doc(db,"users",credential.user.uid));
      if(!snap.exists())throw new Error("Профиль не найден. Возможно, регистрация не завершилась.");
      profile=snap.data();
    }
    showApp(auth.currentUser,profile); await refreshWorkouts(); setPage("dashboard");
  }catch(err){showNotice(err.message==="USERNAME_TAKEN"?"Это имя пользователя уже занято.":normalizeError(err),true);}
  finally{$("authSubmit").disabled=false;}
});
$("logoutBtn").addEventListener("click",async()=>{clearInterval(timerInterval);timerRunning=false;await signOut(auth);showAuth();});
onAuthStateChanged(auth,async user=>{
  if(!user){showAuth();return;}
  try{const snap=await getDoc(doc(db,"users",user.uid));if(!snap.exists()){await signOut(auth);return;}profile=snap.data();showApp(user,profile);await refreshWorkouts();setPage("dashboard");}
  catch(e){showNotice(normalizeError(e),true);}
});

async function refreshWorkouts(){
  if(!currentUser)return;
  const q=query(collection(db,"users",currentUser.uid,"workouts"),orderBy("date","desc"));
  const snap=await getDocs(q);workouts=snap.docs.map(d=>({id:d.id,...d.data()}));
}
document.querySelectorAll(".nav-btn").forEach(b=>b.addEventListener("click",()=>setPage(b.dataset.page)));
document.querySelectorAll("[data-goto]").forEach(b=>b.addEventListener("click",()=>setPage(b.dataset.goto)));

function workoutVolume(w){return (w.exercises||[]).reduce((sum,e)=>sum+(e.sets||[]).reduce((s,x)=>s+(Number(x.weight)||0)*(Number(x.reps)||0),0),0);}
function totalSets(w){return (w.exercises||[]).reduce((s,e)=>s+(e.sets||[]).length,0);}
function renderDashboard(){
  $("statWorkouts").textContent=workouts.length;
  $("statVolume").innerHTML=`${Math.round(workouts.reduce((s,w)=>s+workoutVolume(w),0)).toLocaleString("ru-RU")} <i>кг</i>`;
  let best=null;workouts.forEach(w=>(w.exercises||[]).forEach(e=>(e.sets||[]).forEach(s=>{const weight=Number(s.weight)||0;if(!best||weight>best.weight)best={weight,name:e.name};})));
  $("statBest").textContent=best?`${best.weight} кг`:"—";$("statBestName").textContent=best?best.name:"Пока нет данных";
  const week=new Date();week.setDate(week.getDate()-6);$("statWeek").textContent=workouts.filter(w=>new Date(`${w.date}T23:59:59`)>=week).length;
  const recent=workouts.slice(0,4);$("recentList").classList.toggle("empty",!recent.length);
  $("recentList").innerHTML=recent.length?recent.map(w=>`<div class="recent-item"><div><b>${escapeHtml(w.name)}</b><small>${fmtDate(w.date)} · ${(w.exercises||[]).length} упражн. · ${totalSets(w)} подходов</small></div><span class="item-value">${Math.round(workoutVolume(w))} кг</span></div>`).join(""):"Пока нет тренировок";
  $("popularExercises").innerHTML=exerciseCatalog.slice(0,9).map(x=>`<span class="chip">${escapeHtml(x)}</span>`).join("");
}
function renderHistory(){
  $("historyCount").textContent=`${workouts.length} записей`;
  $("historyList").classList.toggle("empty",!workouts.length);
  $("historyList").innerHTML=workouts.length?workouts.map(w=>`<div class="history-item"><div><b>${escapeHtml(w.name)}</b><small>${fmtDate(w.date)} · ${(w.exercises||[]).length} упражн. · ${totalSets(w)} подходов</small><div class="history-details">${(w.exercises||[]).map(e=>`${escapeHtml(e.name)}: ${(e.sets||[]).map(s=>`${s.weight||0} кг × ${s.reps||0}`).join(", ")}`).join("<br>")}</div></div><div><span class="item-value">${Math.round(workoutVolume(w))} кг</span><br><button class="delete-workout" data-delete="${w.id}">Удалить</button></div></div>`).join(""):"История пока пуста";
  document.querySelectorAll("[data-delete]").forEach(b=>b.addEventListener("click",async()=>{if(!confirm("Удалить эту тренировку?"))return;await deleteDoc(doc(db,"users",currentUser.uid,"workouts",b.dataset.delete));await refreshWorkouts();renderHistory();renderDashboard();}));
}
function renderCalendar(){
  const y=monthCursor.getFullYear(),m=monthCursor.getMonth(),first=new Date(y,m,1),days=new Date(y,m+1,0).getDate();
  $("monthLabel").textContent=first.toLocaleDateString("ru-RU",{month:"long",year:"numeric"});
  const offset=(first.getDay()+6)%7, keys=new Set(workouts.map(w=>w.date));let html=["Пн","Вт","Ср","Чт","Пт","Сб","Вс"].map(x=>`<div class="calendar-weekday">${x}</div>`).join("");
  for(let i=0;i<offset;i++)html+='<div class="calendar-day empty-day"></div>';
  for(let d=1;d<=days;d++){const key=dateKey(new Date(y,m,d)),has=keys.has(key),today=key===dateKey(new Date());html+=`<div class="calendar-day ${has?"has-workout":""} ${today?"today":""}">${d}${has?"<br>●":""}</div>`;}
  $("calendarGrid").innerHTML=html;
}
$("prevMonth").addEventListener("click",()=>{monthCursor.setMonth(monthCursor.getMonth()-1);renderCalendar();});
$("nextMonth").addEventListener("click",()=>{monthCursor.setMonth(monthCursor.getMonth()+1);renderCalendar();});

function renderExerciseChoices(filter=""){
  const list=exerciseCatalog.filter(x=>x.toLowerCase().includes(filter.toLowerCase()));
  $("exerciseChoices").innerHTML=list.map(x=>`<button type="button" class="exercise-choice" data-exercise="${escapeHtml(x)}">${escapeHtml(x)}</button>`).join("")||'<div class="empty">Ничего не найдено</div>';
  document.querySelectorAll("[data-exercise]").forEach(b=>b.addEventListener("click",()=>{addExercise(b.dataset.exercise);$("exerciseDialog").close();}));
}
$("addExerciseBtn").addEventListener("click",()=>{$("exerciseSearch").value="";$("customExercise").value="";renderExerciseChoices();$("exerciseDialog").showModal();});
$("exerciseSearch").addEventListener("input",e=>renderExerciseChoices(e.target.value));
$("addCustomExercise").addEventListener("click",()=>{const name=$("customExercise").value.trim();if(!name){$("customExercise").focus();return;}addExercise(name);$("exerciseDialog").close();});
function addExercise(name){workoutExercises.push({id:crypto.randomUUID(),name,sets:[{weight:"",reps:""}]});renderExerciseEditor();}
function renderExerciseEditor(){
  $("exerciseList").classList.toggle("empty",!workoutExercises.length);
  $("exerciseList").innerHTML=workoutExercises.length?workoutExercises.map((e,i)=>`<div class="exercise-card" data-card="${e.id}"><div class="exercise-card-head"><b>${i+1}. ${escapeHtml(e.name)}</b><button class="remove-btn" data-remove="${e.id}" title="Удалить">×</button></div><div class="set-head"><span>№</span><span>Вес, кг</span><span>Повторения</span><span></span></div>${e.sets.map((s,j)=>`<div class="set-row"><span>${j+1}</span><input type="number" min="0" max="1000" step="0.5" placeholder="0" value="${escapeHtml(s.weight)}" data-field="weight" data-ex="${e.id}" data-set="${j}"><input type="number" min="0" max="1000" step="1" placeholder="0" value="${escapeHtml(s.reps)}" data-field="reps" data-ex="${e.id}" data-set="${j}"><button data-remove-set="${e.id}:${j}" title="Удалить подход">×</button></div>`).join("")}<button class="add-set" data-add-set="${e.id}">＋ Добавить подход</button></div>`).join(""):'<div class="empty">Добавь первое упражнение</div>';
  document.querySelectorAll("[data-field]").forEach(inp=>inp.addEventListener("input",()=>{const ex=workoutExercises.find(x=>x.id===inp.dataset.ex);if(ex)ex.sets[Number(inp.dataset.set)][inp.dataset.field]=inp.value;updateWorkoutSummary();}));
  document.querySelectorAll("[data-remove]").forEach(b=>b.addEventListener("click",()=>{workoutExercises=workoutExercises.filter(x=>x.id!==b.dataset.remove);renderExerciseEditor();}));
  document.querySelectorAll("[data-add-set]").forEach(b=>b.addEventListener("click",()=>{const ex=workoutExercises.find(x=>x.id===b.dataset.addSet);ex.sets.push({weight:"",reps:""});renderExerciseEditor();}));
  document.querySelectorAll("[data-remove-set]").forEach(b=>b.addEventListener("click",()=>{const [id,j]=b.dataset.removeSet.split(":");const ex=workoutExercises.find(x=>x.id===id);if(ex.sets.length>1)ex.sets.splice(Number(j),1);renderExerciseEditor();}));
  updateWorkoutSummary();
}
function updateWorkoutSummary(){$("workoutSummary").textContent=`${workoutExercises.length} упражнений · ${workoutExercises.reduce((s,e)=>s+e.sets.length,0)} подходов`;}
$("saveWorkoutBtn").addEventListener("click",async()=>{
  const name=$("workoutName").value.trim(),date=$("workoutDate").value;
  if(!name||!date){showNotice("Укажи название и дату тренировки.",true);return;}
  if(!workoutExercises.length){showNotice("Добавь хотя бы одно упражнение.",true);return;}
  const exercises=workoutExercises.map(e=>({name:e.name,sets:e.sets.map(s=>({weight:Number(s.weight)||0,reps:Number(s.reps)||0}))}));
  if(exercises.some(e=>e.sets.some(s=>s.weight<0||s.reps<0))){showNotice("Вес и повторения не могут быть отрицательными.",true);return;}
  if(exercises.every(e=>e.sets.every(s=>s.weight===0&&s.reps===0))){showNotice("Заполни хотя бы один подход: укажи вес или повторения.",true);return;}
  $("saveWorkoutBtn").disabled=true;
  try{
    await addDoc(collection(db,"users",currentUser.uid,"workouts"),{name,date,exercises,createdAt:serverTimestamp()});
    await refreshWorkouts();workoutExercises=[];renderExerciseEditor();$("workoutName").value="Силовая тренировка";$("workoutDate").value=dateKey(new Date());renderDashboard();showNotice("Тренировка сохранена.");setPage("history");
  }catch(e){showNotice(normalizeError(e),true);}finally{$("saveWorkoutBtn").disabled=false;}
});

function updateTimerDisplay(){const m=Math.floor(timerRemaining/60),s=timerRemaining%60;$("timerDisplay").textContent=`${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;}
document.querySelectorAll("[data-seconds]").forEach(b=>b.addEventListener("click",()=>{clearInterval(timerInterval);timerRunning=false;timerSeconds=Number(b.dataset.seconds);timerRemaining=timerSeconds;document.querySelectorAll("[data-seconds]").forEach(x=>x.classList.toggle("selected",x===b));$("timerStart").textContent="Старт";updateTimerDisplay();}));
$("timerStart").addEventListener("click",()=>{
  if(timerRunning){clearInterval(timerInterval);timerRunning=false;$("timerStart").textContent="Продолжить";return;}
  if(timerRemaining<=0)timerRemaining=timerSeconds;
  timerRunning=true;$("timerStart").textContent="Пауза";
  timerInterval=setInterval(()=>{timerRemaining--;updateTimerDisplay();if(timerRemaining<=0){clearInterval(timerInterval);timerRunning=false;$("timerStart").textContent="Повторить";showNotice("Время отдыха закончилось.");}},1000);
});
$("timerReset").addEventListener("click",()=>{clearInterval(timerInterval);timerRunning=false;timerRemaining=timerSeconds;$("timerStart").textContent="Старт";updateTimerDisplay();});
updateTimerDisplay();

async function loadFriendsPage(){
  try{
    const [aSnap,bSnap,inSnap,outSnap]=await Promise.all([
      getDocs(query(collection(db,"friendships"),where("userA","==",currentUser.uid))),
      getDocs(query(collection(db,"friendships"),where("userB","==",currentUser.uid))),
      getDocs(query(collection(db,"friendRequests"),where("to","==",currentUser.uid))),
      getDocs(query(collection(db,"friendRequests"),where("from","==",currentUser.uid)))
    ]);
    const merged=new Map();
    [...aSnap.docs,...bSnap.docs].forEach(d=>merged.set(d.id,{id:d.id,...d.data()}));
    friends=[...merged.values()];
    requests=inSnap.docs.map(d=>({id:d.id,...d.data()})).filter(r=>r.status==="pending");
    const outgoing=outSnap.docs.map(d=>d.data()).filter(r=>r.status==="pending");
    $("incomingRequests").classList.toggle("empty",!requests.length);
    $("incomingRequests").innerHTML=requests.length?requests.map(r=>`<div class="simple-item"><div><b>${escapeHtml(r.fromName||"Пользователь")}</b><small>Хочет добавить тебя</small></div><div><button class="primary" data-accept="${r.id}" data-from="${r.from}">Принять</button> <button class="text-btn" data-reject="${r.id}">Отклонить</button></div></div>`).join(""):"Нет новых заявок";
    $("friendsList").classList.toggle("empty",!friends.length);
    $("friendsList").innerHTML=friends.length?friends.map(f=>{const uid=f.userA===currentUser.uid?f.userB:f.userA;return `<div class="simple-item"><div><b>${escapeHtml(f.names?.[uid]||"Друг")}</b><small>Вы друзья</small></div><button class="text-btn" data-view-friend="${uid}">Сравнить →</button></div>`;}).join(""):"Пока никого нет";
    if(outgoing.length)$("incomingRequests").insertAdjacentHTML("beforeend",`<p class="tiny muted">Отправлено заявок: ${outgoing.length}</p>`);
    document.querySelectorAll("[data-accept]").forEach(b=>b.addEventListener("click",()=>acceptFriend(b.dataset.accept,b.dataset.from)));
    document.querySelectorAll("[data-reject]").forEach(b=>b.addEventListener("click",()=>rejectFriend(b.dataset.reject)));
    document.querySelectorAll("[data-view-friend]").forEach(b=>b.addEventListener("click",()=>viewFriend(b.dataset.viewFriend)));
  }catch(e){showNotice(normalizeError(e),true);}
}
$("friendForm").addEventListener("submit",async e=>{
  e.preventDefault();const name=$("friendUsername").value.trim().toLowerCase();
  if(!usernameValid(name)){showNotice("Проверь имя: 3–20 символов, латиница, цифры или _.",true);return;}
  if(name===profile.username){showNotice("Нельзя добавить самого себя.",true);return;}
  try{
    const uname=await getDoc(doc(db,"usernames",name));if(!uname.exists()){showNotice("Пользователь не найден.",true);return;}
    const target=uname.data().uid;
    if(friends.some(f=>f.userA===target||f.userB===target)){showNotice("Вы уже друзья.",true);return;}
    const existing=await getDocs(query(collection(db,"friendRequests"),where("from","==",currentUser.uid),where("to","==",target),where("status","==","pending")));
    if(!existing.empty){showNotice("Заявка уже отправлена.");return;}
    await addDoc(collection(db,"friendRequests"),{from:currentUser.uid,fromName:profile.username,to:target,status:"pending",createdAt:serverTimestamp()});
    $("friendUsername").value="";showNotice("Заявка отправлена.");await loadFriendsPage();
  }catch(err){showNotice(normalizeError(err),true);}
});
async function acceptFriend(requestId,fromUid){
  try{
    const ref=doc(db,"friendRequests",requestId),snap=await getDoc(ref);if(!snap.exists()||snap.data().to!==currentUser.uid||snap.data().status!=="pending")throw new Error("Заявка уже недоступна.");
    const a=[currentUser.uid,fromUid].sort(),id=`${a[0]}_${a[1]}`;
    await runTransaction(db,async tx=>{
      const r=await tx.get(ref);if(!r.exists()||r.data().to!==currentUser.uid||r.data().status!=="pending")throw new Error("Заявка уже обработана.");
      tx.set(doc(db,"friendships",id),{userA:a[0],userB:a[1],names:{[currentUser.uid]:profile.username,[fromUid]:r.data().fromName||"Друг"},requestId,createdAt:serverTimestamp()});
      tx.update(ref,{status:"accepted"});
    });
    showNotice("Теперь вы друзья.");await loadFriendsPage();
  }catch(e){showNotice(normalizeError(e),true);}
}
async function rejectFriend(id){try{await updateDoc(doc(db,"friendRequests",id),{status:"rejected"});await loadFriendsPage();}catch(e){showNotice(normalizeError(e),true);}}
async function viewFriend(uid){
  selectedFriend=uid;
  try{
    const userSnap=await getDoc(doc(db,"users",uid));if(!userSnap.exists())throw new Error("Профиль друга не найден.");
    const q=query(collection(db,"users",uid,"workouts"),orderBy("date","desc"));
    const snap=await getDocs(q),list=snap.docs.map(d=>({id:d.id,...d.data()}));
    $("friendCompare").classList.remove("hidden");$("compareTitle").textContent=`Тренировки: ${userSnap.data().username}`;
    $("compareContent").innerHTML=`<div class="stats-grid"><div class="stat-card"><span>ТРЕНИРОВОК</span><strong>${list.length}</strong></div><div class="stat-card"><span>ОБЪЁМ</span><strong>${Math.round(list.reduce((s,w)=>s+workoutVolume(w),0))} кг</strong></div></div><div class="history-list" style="margin-top:14px">${list.slice(0,8).map(w=>`<div class="recent-item"><div><b>${escapeHtml(w.name)}</b><small>${fmtDate(w.date)} · ${totalSets(w)} подходов</small></div><span class="item-value">${Math.round(workoutVolume(w))} кг</span></div>`).join("")||'<div class="empty">Друг пока не добавил тренировки</div>'}</div>`;
  }catch(e){showNotice(normalizeError(e),true);}
}
$("closeCompare").addEventListener("click",()=>$("friendCompare").classList.add("hidden"));

async function loadNotes(){
  try{const snap=await getDoc(doc(db,"users",currentUser.uid,"private","notes"));$("notesText").value=snap.exists()?snap.data().text||"":"";$("notesStatus").textContent="Заметки сохраняются в аккаунте";}
  catch(e){showNotice(normalizeError(e),true);}
}
$("saveNotesBtn").addEventListener("click",async()=>{
  $("saveNotesBtn").disabled=true;
  try{await setDoc(doc(db,"users",currentUser.uid,"private","notes"),{text:$("notesText").value,updatedAt:serverTimestamp()});$("notesStatus").textContent="Сохранено";showNotice("Заметки сохранены.");}
  catch(e){showNotice(normalizeError(e),true);}finally{$("saveNotesBtn").disabled=false;}
});
