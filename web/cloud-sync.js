import {CLOUD} from './cloud-config.js';
const keyRx=/^sb_publishable_[A-Za-z0-9_-]+$/;
const urlRx=/^https:\/\/[a-z0-9-]+\.supabase\.co$/;
export const cloudAvailable=Boolean(CLOUD&&urlRx.test(CLOUD.url)&&keyRx.test(CLOUD.key));

export function stable(value){
  if(Array.isArray(value))return '['+value.map(stable).join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.keys(value).sort()
    .map(k=>JSON.stringify(k)+':'+stable(value[k])).join(',')+'}';
  return JSON.stringify(value);
}
export async function fingerprint(value) {
  const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable(value)));
  return [...new Uint8Array(b)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export function planSync({remote,localHash,remoteHash,base,hasLocal}) {
  if(remote.revision===0)return base ? 'conflict' : 'push';
  if(localHash===remoteHash)return 'match';
  if(!base)return hasLocal?'conflict':'pull';
  if(localHash===base.hash)return 'pull';
  if(remote.revision===base.rev)return 'push';
  return 'conflict';
}

export function createClient(config=CLOUD, storage=globalThis.localStorage, fetcher=globalThis.fetch){
  const sessionKey='pitanie-cloud-session-1';
  const get=()=>{
    try{return JSON.parse(storage.getItem(sessionKey));}catch{return null;}
  };
  const set=s=>{
    if(s)storage.setItem(sessionKey,JSON.stringify(s));
    else storage.removeItem(sessionKey);
  };
  async function request(path,data,token){
    const headers={'Content-Type':'application/json',apikey:config.key};
    if(token)headers.Authorization='Bearer '+token;
    const r=await fetcher(config.url+path,{method:'POST',headers,body:JSON.stringify(data),cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
    if(!r.ok){const e=new Error('Не удалось выполнить запрос');e.status=r.status;throw e;}
    return r.status===204?null:await r.json();
  }
  function session(s){
    if(!s?.access_token||!s?.refresh_token||!s?.user?.id)throw Error('Сессия входа не получена.');
    const saved={user:s.user.id,email:s.user.email,access:s.access_token,refresh:s.refresh_token,
      expires:Date.now()+1000*(Number(s.expires_in)||3600)};
    set(saved);return saved;
  }
  let refreshJob;
  async function token(){
    const s=get();if(!s)throw Error('Войдите снова.');
    if(s.expires>Date.now()+60000)return s.access;
    if(!refreshJob)refreshJob=request('/auth/v1/token?grant_type=refresh_token',{refresh_token:s.refresh})
      .then(data=>{
        if(get()?.refresh!==s.refresh)throw Error('Сессия изменилась.');
        return session(data).access;
      }).catch(e=>{if(e.status===400||e.status===401)set(null);throw e;}).finally(()=>{refreshJob=null;});
    return refreshJob;
  }
  const rpc=async(name,data)=>request('/rest/v1/rpc/'+name,data,await token());
  return {
    active:()=>get()?{user:get().user,email:get().email}:null,
    sendCode:email=>request('/auth/v1/otp',{email,create_user:true}),
    verify:async(email,code)=>session(await request('/auth/v1/verify',{email,token:code,type:'email'})),
    signOut:async()=>{
      const active=get();set(null);
      if(active)try{await request('/auth/v1/logout?scope=local',{},active.access);}catch{}
    },
    read:()=>rpc('pitanie_diary_read',{}),
    write:(rev,snapshot)=>rpc('pitanie_diary_write',{expected:rev,payload:snapshot}),
    remove:()=>rpc('pitanie_diary_delete',{})
  };
}
