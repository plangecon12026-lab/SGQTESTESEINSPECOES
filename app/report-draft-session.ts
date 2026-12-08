// Opening the editor discovers old work but never applies it to the new form.
export async function previousEngineeringDraft<T extends {savedAt:string}>(
  read: (key:string)=>Promise<T|undefined>,
  write: (key:string,value:T)=>Promise<void>,
): Promise<T|undefined> {
  const active=await read('engineering-active');
  if (!active) return read('engineering-previous');
  // Keep an archive as well, so starting another inspection cannot erase old work.
  await write('engineering-archive-'+active.savedAt,active);
  await write('engineering-previous',active);
  return active;
}
