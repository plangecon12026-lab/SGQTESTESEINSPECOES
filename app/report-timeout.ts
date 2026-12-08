export async function reportStep<T>(work: Promise<T>, label: string, milliseconds = 60000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Tempo de espera excedido: ${label}. Seus dados continuam no formulário. Verifique a conexão e consulte o histórico antes de tentar novamente.`)), milliseconds);
    })]);
  } finally { clearTimeout(timer!); }
}
