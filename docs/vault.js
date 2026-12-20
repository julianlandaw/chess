// Keep a synchronous directory for the library UI. Store games and large
// downloads separately so saving one game never rewrites the whole library.
const Vault = (() => {
  let db, channel;
  const games=new Map();
  function operation(store,mode,run) {
    if(!db) return Promise.resolve();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(store,mode);
      const req=run(tx.objectStore(store));
      tx.oncomplete=()=>resolve(req?.result);
      tx.onabort=()=>reject(tx.error || Error('Storage write interrupted.'));
    });
  }
  const get=(store,key)=>operation(store,'readonly',s=>s.get(key));
  const put=(store,key,item)=>operation(store,'readwrite',s=>s.put(item,key));
  const remove=(store,key)=>operation(store,'readwrite',s=>s.delete(key));
  const clear=store=>operation(store,'readwrite',s=>s.clear());
  function warning(){ window.dispatchEvent(new Event('storage-error')); }
  async function init(){
    try{
      db=await new Promise((resolve,reject)=>{
        const request=indexedDB.open('quietKnight',1);
        request.onupgradeneeded=()=>{
          for(const key of ['games','reports','cache']) request.result.createObjectStore(key);
        };
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error);
      });
      db.onversionchange=()=>db.close();
      const records=await operation('games','readonly',s=>s.getAll());
      for(const game of records) games.set(game.id,game);
      const legacy=Library.read('games',[]);
      if(Array.isArray(legacy)&&legacy.length){
        const missing=legacy.filter(g=>g?.id && !games.has(g.id));
        await operation('games','readwrite',s=>{for(const g of missing) s.put(g,g.id);});
        for(const g of missing) games.set(g.id,g);
        Library.remove('games');
      }
      if(typeof BroadcastChannel!=='undefined'){
        channel=new BroadcastChannel('quietKnight.library');
        channel.onmessage=async({data})=>{
          const game=await get('games',data);
          if(game) games.set(data,game); else games.delete(data);
          if(tab==='games') renderGames();
        };
      }
    }catch{
      db=null;
      for(const g of Library.read('games',[])||[]) if(g?.id) games.set(g.id,g);
      warning();
    }
  }
  function list(){return [...games.values()].sort((a,b)=>String(b.date).localeCompare(String(a.date)));}
  function change(id,record){
    if(record) games.set(id,record); else games.delete(id);
    if(!db){Library.write('games',list());return Promise.resolve();}
    return (record?put('games',id,record):remove('games',id)).then(()=>channel?.postMessage(id)).catch(warning);
  }
  return {init,get,put,remove,clear,list,save:g=>change(g.id,g),delete:id=>change(id),warning,
    find:id=>games.get(id),get available(){return !!db;}};
})();
