const label=()=>document.getElementById('offline-state');
function present(text,state){
  const node=label();
  if(node){node.textContent=text;node.dataset.offline=state;}
}
function confirm(worker){
  return new Promise(resolve=>{
    const chan=new MessageChannel();
    const timeout=setTimeout(()=>{chan.port1.close();resolve(false);},2600);
    chan.port1.onmessage=event=>{
      clearTimeout(timeout);chan.port1.close();resolve(event.data?.ready===true);
    };
    worker.postMessage('PITANIE_OFFLINE_STATUS',[chan.port2]);
  });
}
async function status(registration){
  const worker=registration.active;
  const ready=worker&&await confirm(worker);
  if(ready)present('Готово к работе без интернета','ready');
  else present('Офлайн-копия ещё не сохранена. Откройте страницу при доступном интернете.','pending');
}
async function setup(){
  if(!('serviceWorker' in navigator)){
    present('Этот браузер не может сохранить приложение офлайн. Откройте ссылку в Safari или Chrome.','pending');
    return;
  }
  present('Сохраняем приложение для работы без интернета…','pending');
  try{
    const registration=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
    const watch=worker=>{
      if(!worker)return;
      worker.addEventListener('statechange',()=>{
        if(worker.state==='activated')void status(registration);
        else if(worker.state==='redundant'&&!registration.active)
          present('Не удалось сохранить офлайн-копию. Откройте страницу ещё раз при доступном интернете.','pending');
      });
    };
    navigator.serviceWorker.addEventListener('controllerchange',()=>void status(registration));
    registration.addEventListener('updatefound',()=>watch(registration.installing));
    watch(registration.installing);
    if(registration.active)await status(registration);
  }catch{
    present('Офлайн-копия пока недоступна.','pending');
  }
}
void setup();
