import {cloudAvailable,createClient,fingerprint,planSync} from './cloud-sync.js';
import {parseDiary,serializeDiary} from './backup.js';

const key=(user,suffix)=>'pitanie-cloud-1:'+user+':'+suffix;
const read=(user,k)=>{
  try{return JSON.parse(localStorage.getItem(key(user,k)));}catch{return null;}
};
const write=(user,k,v)=>{localStorage.setItem(key(user,k),JSON.stringify(v));};
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function createCloudPanel({getDiary,applyDiary,download}){
  if(!cloudAvailable)return null;
  const api=createClient();
  let email='', sent=false, busy=false, notice='', conflict=null, timer, tick;
  const hasData=({profile,menu,days,favorites})=>Boolean(profile||menu||Object.keys(days).length||favorites.length);
  const htmlButton=(label,action,style='secondary')=>'<button type="button" class="'+style+' button-sm" data-cloud="'+action+'"'+(busy?' disabled':'')+'>'+label+'</button>';
  function render(){
    const el=document.getElementById('cloud-sync-panel');if(!el)return;
    const active=api.active(), enabled=active&&read(active.user,'enabled');
    el.innerHTML='<h3>Дневник на нескольких устройствах</h3>'+
      '<p class="small muted">Вход не нужен для меню и местного дневника. При включении синхронизации копия дневника и профиля сохранится в вашем аккаунте.</p>'+
      '<p class="small" role="status">'+escape(notice)+'</p>'+
      (!active?'<form id="cloud-email-form" class="fields">'+
        '<label class="field">Электронная почта<input type="email" name="email" autocomplete="email" inputmode="email" maxlength="254" required value="'+escape(email)+'"'+(sent?' readonly':'')+'></label>'+
        (sent?'<label class="field">Код из письма<input name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></label>':'')+
        '<div class="row-actions span-all"><button type="submit" class="primary button-sm"'+(busy?' disabled':'')+'>'+(sent?'Войти':'Получить код')+'</button>'+
        (sent?htmlButton('Другая почта','reset','quiet'):'')+'</div></form>':
      '<p class="small">Вы вошли как <b>'+escape(active.email)+'</b></p>'+
      (conflict?'<p class="notice">На устройствах разные записи. Выберите, какую копию сохранить. Прежняя версия останется доступна для скачивания.</p><div class="row-actions">'+
        htmlButton('Оставить записи с этого устройства','keep')+
        (conflict.remote.snapshot?htmlButton('Загрузить записи из аккаунта','restore'):'')+'</div>':'')+
      '<div class="row-actions">'+
        (enabled?htmlButton('Синхронизировать сейчас','sync','primary')+htmlButton('Выключить синхронизацию','disable','quiet'):
          htmlButton('Включить синхронизацию','enable','primary'))+
        (read(active.user,'backup')?htmlButton('Скачать предыдущую копию','backup','quiet'):'')+
        htmlButton('Выйти','sign-out','quiet')+
        htmlButton('Удалить копию из аккаунта','delete','quiet')+'</div>');
  }
  async function getCopies(){
    const active=api.active();if(!active)throw Error('Сначала войдите.');
    const {user}=active;
    const remote=await api.read();
    if(api.active()?.user!==user)throw Error('Сессия входа изменилась.');
    if(!Number.isSafeInteger(remote?.revision)||remote.revision<0||(remote.revision===0&&remote.snapshot!=null))
      throw Error('Не удалось проверить версию дневника.');
    if(remote.revision)parseDiary(JSON.stringify(remote.snapshot));
    const local=JSON.parse(serializeDiary(getDiary())), localHash=await fingerprint(local);
    return {user,remote,local,localHash,remoteHash:remote.revision?await fingerprint(remote.snapshot):null};
  }
  async function keep(p,manual=false){
    if(manual&&p.remote.snapshot)write(p.user,'backup',p.remote.snapshot);
    const result=await api.write(p.remote.revision,p.local);
    if(api.active()?.user!==p.user)throw Error('Сессия входа изменилась.');
    if(result.conflict){
      conflict=await getCopies();notice='На другом устройстве появилась новая запись.';return;
    }
    if(!Number.isSafeInteger(result.revision)||result.revision<=p.remote.revision)throw Error('Подтверждение сохранения не получено.');
    write(p.user,'base',{rev:result.revision,hash:p.localHash});conflict=null;notice='Дневник синхронизирован.';
  }
  async function restore(p){
    if(!p.remote.snapshot)throw Error('Нет записи для восстановления.');
    const latest=await fingerprint(JSON.parse(serializeDiary(getDiary())));
    if(latest!==p.localHash||api.active()?.user!==p.user)throw Error('Записи изменились. Синхронизируйте ещё раз.');
    if(hasData(p.local.diary))write(p.user,'backup',p.local);
    if(!applyDiary(parseDiary(JSON.stringify(p.remote.snapshot))))throw Error('Браузер не сохранил копию.');
    write(p.user,'base',{rev:p.remote.revision,hash:p.remoteHash});
    conflict=null;notice='Дневник из аккаунта открыт на этом устройстве.';
  }
  async function synchronize(action='sync'){
    if(action==='keep'||action==='restore'){
      if(!conflict)throw Error('Сначала сравните копии.');
      const latest=await getCopies();
      if(latest.remote.revision!==conflict.remote.revision||latest.localHash!==conflict.localHash){
        conflict=latest;notice='Записи изменились. Проверьте копии ещё раз.';return;
      }
      if(action==='keep')await keep(latest,true);else await restore(latest);
      return;
    }
    const p=await getCopies(), base=read(p.user,'base');
    const next=planSync({...p,base,hasLocal:hasData(p.local.diary)});
    if(next==='conflict'){conflict=p;notice='Выберите, как объединить устройства.';}
    if(next==='push'){await keep(p);}
    if(next==='pull'){
      if(!base){conflict=p;notice='В аккаунте уже есть дневник. Нажмите «Загрузить записи из аккаунта».';}
      else await restore(p);
    }
    if(next==='match'){
      write(p.user,'base',{rev:p.remote.revision,hash:p.localHash});
      conflict=null;notice='Дневник синхронизирован.';
    }
  }
  async function run(task){
    if(busy)return;
    busy=true;notice='Выполняется…';render();
    try{await task();}
    catch(error){
      notice=!navigator.onLine?'Нет связи. Записи остались на этом устройстве.':
        error.status===429?'Слишком много попыток. Попробуйте позже.':
        error.status===400||error.status===401||error.status===403?'Не удалось подтвердить вход или доступ. Проверьте код или войдите снова.':
        'Не удалось завершить действие. Локальные записи не удалены.';
    }finally{busy=false;render();}
  }
  document.addEventListener('submit',e=>{
    if(e.target.id!=='cloud-email-form')return;
    e.preventDefault();
    const form=new FormData(e.target);
    email=String(form.get('email')??'').trim();
    const code=String(form.get('code')??'').trim();
    void run(async()=>{
      if(!sent){await api.sendCode(email);sent=true;notice='Письмо отправлено. Введите код.';return;}
      await api.verify(email,code);sent=false;notice='Вы вошли. Включите синхронизацию, если хотите перенести дневник.';
    });
  });
  document.addEventListener('click',e=>{
    const action=e.target.closest('button[data-cloud]')?.dataset.cloud;
    if(!action||busy)return;
    if(action==='reset'){sent=false;notice='';render();return;}
    const active=api.active();if(!active)return;
    const {user}=active;
    if(action==='backup'){
      const backup=read(user,'backup');if(backup)download(JSON.stringify(backup,null,2));return;
    }
    if(action==='disable'){
      write(user,'enabled',false);conflict=null;notice='Синхронизация выключена.';render();return;
    }
    if(action==='delete'&&!window.confirm('Удалить дневник из аккаунта? Записи на этом устройстве останутся.'))return;
    void run(async()=>{
      if(action==='sign-out'){
        write(user,'enabled',false);await api.signOut();email='';sent=false;conflict=null;notice='Вы вышли. Записи остались в браузере.';return;
      }
      if(action==='delete'){
        write(user,'enabled',false);await api.remove();write(user,'base',null);conflict=null;notice='Копия из аккаунта удалена.';return;
      }
      if(action==='enable')write(user,'enabled',true);
      if(action==='sync'&&!read(user,'enabled'))return;
      await synchronize(action);
    });
  });
  function background(){
    const active=api.active();
    if(active&&read(active.user,'enabled')&&navigator.onLine&&!busy&&!conflict)
      void run(()=>synchronize());
  }
  function queue(){clearTimeout(timer);timer=setTimeout(background,1200);}
  window.addEventListener('online',queue);
  document.addEventListener('visibilitychange',()=>{
    clearInterval(tick);
    if(!document.hidden){queue();tick=setInterval(background,45000);}
  });
  if(!document.hidden)tick=setInterval(background,45000);
  queue();
  return {render,queue};
}
