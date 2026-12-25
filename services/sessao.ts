import * as SecureStore from 'expo-secure-store';

import type { Psicologo } from '@/types/psicologo';

const CHAVE_SESSAO = 'sessao.psicologo';
const CHAVE_TOKEN = 'sessao.token';
const CHAVE_SESSAO_ANTIGA = 'sessao.psicologoId';

export interface Sessao {
  psicologo: Psicologo;
  token: string | null;
}

export async function salvarSessao(psicologo: Psicologo, token: string): Promise<void> {
  if (!(await SecureStore.isAvailableAsync())) return;
  await SecureStore.setItemAsync(CHAVE_SESSAO, JSON.stringify(psicologo));
  await SecureStore.setItemAsync(CHAVE_TOKEN, token);
}

export async function lerSessao(): Promise<Sessao | null> {
  if (!(await SecureStore.isAvailableAsync())) return null;

  if (await SecureStore.getItemAsync(CHAVE_SESSAO_ANTIGA)) {
    await SecureStore.deleteItemAsync(CHAVE_SESSAO_ANTIGA);
  }

  const valor = await SecureStore.getItemAsync(CHAVE_SESSAO);
  if (!valor) return null;
  try {
    const dados = JSON.parse(valor) as Partial<Psicologo>;
    if (typeof dados.id === 'string' && typeof dados.nome === 'string' && typeof dados.email === 'string') {
      const token = await SecureStore.getItemAsync(CHAVE_TOKEN);
      return { psicologo: { id: dados.id, nome: dados.nome, email: dados.email }, token };
    }
  } catch {
  }
  await limparSessao();
  return null;
}

export async function esquecerToken(): Promise<void> {
  if (!(await SecureStore.isAvailableAsync())) return;
  await SecureStore.deleteItemAsync(CHAVE_TOKEN);
}

export async function limparSessao(): Promise<void> {
  if (!(await SecureStore.isAvailableAsync())) return;
  await SecureStore.deleteItemAsync(CHAVE_SESSAO);
  await SecureStore.deleteItemAsync(CHAVE_TOKEN);
}
