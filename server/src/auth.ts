async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/**
 * Compara os resumos, sempre de 32 bytes, percorrendo todos eles: o tempo
 * de resposta não revela quantos caracteres da chave estavam certos.
 */
export async function hasValidToken(request: Request, expected: string): Promise<boolean> {
  const received = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1] ?? '';
  const [a, b] = await Promise.all([sha256(received), sha256(expected)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return received !== '' && difference === 0;
}
