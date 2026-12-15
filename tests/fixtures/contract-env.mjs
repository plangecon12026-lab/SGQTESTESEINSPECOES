import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
export const sqlite=new DatabaseSync(':memory:');
for(const f of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+f,'utf8'));
class Statement{
 constructor(sql,args=[]){this.sql=sql;this.args=args;}
 bind(...args){return new Statement(this.sql,args)}
 async first(column){const row=sqlite.prepare(this.sql).get(...this.args);return row?(column?row[column]:row):null;}
 async all(){return {results:sqlite.prepare(this.sql).all(...this.args),success:true};}
 async run(){const info=sqlite.prepare(this.sql).run(...this.args);return {results:[],success:true,meta:{changes:info.changes}};}
 async raw(){return sqlite.prepare(this.sql).all(...this.args).map(Object.values);}
}
const blobs=new Map();
export const env={DB:{prepare(sql){return new Statement(sql)},async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const st of statements){const stmt=sqlite.prepare(st.sql);if(stmt.columns().length)results.push({results:stmt.all(...st.args),success:true});else{const info=stmt.run(...st.args);results.push({results:[],success:true,meta:{changes:info.changes}})}}sqlite.exec('COMMIT');return results}catch(e){sqlite.exec('ROLLBACK');throw e}}},BUCKET:{async delete(keys){for(const key of Array.isArray(keys)?keys:[keys])blobs.delete(key)},async put(key,value,opts){blobs.set(key,{bytes:await new Response(value).arrayBuffer(),opts})},async get(key){const v=blobs.get(key);return v?{body:v.bytes,httpMetadata:v.opts?.httpMetadata}:null}}};
