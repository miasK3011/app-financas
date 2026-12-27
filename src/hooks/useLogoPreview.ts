import { useCallback, useEffect, useRef, useState } from 'react';

import {
  discardLogoPreview,
  downloadLogoPreview,
  isLogoLookupAvailable,
  normalizeDomain,
} from '@/repositories/logoStore';

const LOGO_LOOKUP_DEBOUNCE_MS = 700;

function savedState(saved?: { dominio: string | null; uri: string | null }): LogoState {
  const host = normalizeDomain(saved?.dominio ?? '');
  if (!host || !saved?.uri) return { status: 'idle' };
  return { status: 'found', host, uri: saved.uri, saved: true };
}

/**
 * Logotipo mostrado na tela para o domínio digitado. `saved` = é o
 * logotipo já gravado no dono (nunca apagado como prévia).
 */
export type LogoState =
  | { status: 'idle' }
  | { status: 'loading'; host: string }
  | { status: 'found'; host: string; uri: string; saved: boolean }
  | { status: 'notFound' | 'error'; host: string };

export type LogoPersistence = {
  /** Adota a prévia (ou remove o logotipo com `null`); retorna o URI salvo. */
  save: (previewUri: string | null) => Promise<string | null>;
  /** Sem conexão ao salvar: marca para buscar de novo depois (FR-060). */
  markPending: () => Promise<void>;
  /** Salvou antes de a prévia terminar: busca e salva em segundo plano. */
  fetchInBackground: (host: string) => Promise<void>;
};

/**
 * FR-057/FR-058: busca o logotipo enquanto o domínio é digitado (com
 * debounce), sem buscar de novo um domínio que já está na tela, e
 * descarta as prévias não usadas. Compartilhado por Estabelecimento e
 * Cartão.
 *
 * @param ready `false` enquanto a tela ainda carrega o dono — evita
 *   buscar o domínio salvo antes de `showSaved` exibir o logotipo dele.
 */
export function useLogoPreview(
  dominio: string,
  ready: boolean,
  initialSaved?: { dominio: string | null; uri: string | null },
) {
  const [logo, setLogo] = useState<LogoState>(() => savedState(initialSaved));
  // Último logo exibido, pra descartar o arquivo de prévia ao sair da tela.
  const logoRef = useRef(logo);
  // Domínio cujo logotipo já está na tela (ou sendo buscado).
  const requestedHostRef = useRef<string | null>(logo.status === 'found' ? logo.host : '');
  useEffect(() => {
    logoRef.current = logo;
  }, [logo]);

  /** Exibe o logotipo já salvo do dono (sem buscar de novo). */
  const showSaved = useCallback((savedDominio: string | null, uri: string | null) => {
    const state = savedState({ dominio: savedDominio, uri });
    if (state.status !== 'found') return;
    requestedHostRef.current = state.host;
    setLogo(state);
  }, []);

  const host = normalizeDomain(dominio);
  useEffect(() => {
    if (!isLogoLookupAvailable || !ready || host === requestedHostRef.current) return;
    requestedHostRef.current = host;
    const previous = logoRef.current;
    if (previous.status === 'found' && !previous.saved) discardLogoPreview(previous.uri);
    if (!host) {
      setLogo({ status: 'idle' });
      return;
    }

    let done = false;
    let cancelled = false;
    setLogo({ status: 'loading', host });
    const timer = setTimeout(async () => {
      const result = await downloadLogoPreview(host);
      done = true;
      if (cancelled) {
        if (result.status === 'found') discardLogoPreview(result.uri);
        return;
      }
      setLogo(
        result.status === 'found'
          ? { status: 'found', host, uri: result.uri, saved: false }
          : { status: result.status, host },
      );
    }, LOGO_LOOKUP_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      // Busca interrompida: permite que a próxima execução busque de novo.
      if (!done) requestedHostRef.current = null;
    };
  }, [host, ready]);

  useEffect(
    () => () => {
      const last = logoRef.current;
      if (last.status === 'found' && !last.saved) discardLogoPreview(last.uri);
    },
    [],
  );

  /**
   * Aplica ao dono o logotipo que está na tela: a prévia baixada,
   * nenhum (domínio vazio ou sem logotipo), pendente (sem conexão) ou —
   * se salvou antes de a busca terminar — busca em segundo plano.
   */
  const persist = useCallback(async ({ save, markPending, fetchInBackground }: LogoPersistence) => {
    const current = logoRef.current;
    if (current.status === 'loading') {
      fetchInBackground(current.host).catch(() => {});
      return;
    }
    if (current.status === 'found') {
      if (current.saved) return;
      const uri = await save(current.uri);
      if (uri) setLogo({ ...current, uri, saved: true });
      return;
    }
    if (current.status === 'error') {
      await markPending();
      return;
    }
    await save(null);
  }, []);

  return { logo, showSaved, persist };
}
