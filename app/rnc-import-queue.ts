export async function runImportBatch<T>(items:T[],save:(item:T)=>Promise<boolean>,progress:(index:number)=>void){
 let success=0,failed=0;
 for(let i=0;i<items.length;i++){
  progress(i);
  try{if(await save(items[i]))success++;else failed++;}catch{failed++;}
 }
 return {success,failed};
}
