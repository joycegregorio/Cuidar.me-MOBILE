import * as SecureStore from 'expo-secure-store';

import { esquecerToken, lerSessao, limparSessao, salvarSessao } from '@/services/sessao';

jest.mock('expo-secure-store', () => ({
  isAvailableAsync: jest.fn(),
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const loja = jest.mocked(SecureStore);
let guardado: Map<string, string>;

const ana = { id: 'ps1', nome: 'Ana', email: 'ana@exemplo.com' };

beforeEach(() => {
  guardado = new Map();
  loja.isAvailableAsync.mockResolvedValue(true);
  loja.getItemAsync.mockImplementation(async (chave) => guardado.get(chave) ?? null);
  loja.setItemAsync.mockImplementation(async (chave, valor) => {
    guardado.set(chave, valor);
  });
  loja.deleteItemAsync.mockImplementation(async (chave) => {
    guardado.delete(chave);
  });
});

test('guarda e lê o psicólogo com o token', async () => {
  await salvarSessao(ana, 'abc');

  await expect(lerSessao()).resolves.toEqual({ psicologo: ana, token: 'abc' });
});

test('sessão de uma versão antiga, sem token, volta com token vazio', async () => {
  guardado.set('sessao.psicologo', JSON.stringify(ana));

  await expect(lerSessao()).resolves.toEqual({ psicologo: ana, token: null });
});

test('esquecer o token mantém quem era o psicólogo', async () => {
  await salvarSessao(ana, 'abc');

  await esquecerToken();

  await expect(lerSessao()).resolves.toEqual({ psicologo: ana, token: null });
});

test('sair apaga o psicólogo e o token', async () => {
  await salvarSessao(ana, 'abc');

  await limparSessao();

  await expect(lerSessao()).resolves.toBeNull();
  expect(guardado.size).toBe(0);
});

test.each([
  ['JSON quebrado', '{ana'],
  ['campos faltando', JSON.stringify({ id: 'ps1' })],
])('sessão inválida (%s) é apagada', async (_caso, valor) => {
  guardado.set('sessao.psicologo', valor);
  guardado.set('sessao.token', 'abc');

  await expect(lerSessao()).resolves.toBeNull();
  expect(guardado.size).toBe(0);
});

test('apaga a chave da versão antiga do app', async () => {
  guardado.set('sessao.psicologoId', 'ps1');

  await lerSessao();

  expect(guardado.has('sessao.psicologoId')).toBe(false);
});

test('sem armazenamento seguro, não guarda nem lê nada', async () => {
  loja.isAvailableAsync.mockResolvedValue(false);

  await salvarSessao(ana, 'abc');

  await expect(lerSessao()).resolves.toBeNull();
  expect(loja.setItemAsync).not.toHaveBeenCalled();
});
