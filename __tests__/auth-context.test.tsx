import { act, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { AuthProvider, useAuth } from '@/contexts/auth-context';
import { limparDadosLocais } from '@/database/dadosLocais';
import { aoExpirarSessao, definirToken } from '@/services/api';
import { autenticarPsicologo, cadastrarPsicologo } from '@/services/authService';
import { esquecerToken, lerSessao, limparSessao, salvarSessao } from '@/services/sessao';
import { sincronizarTudo } from '@/services/sincronizacao';

jest.mock('expo-sqlite', () => {
  const banco = { nome: 'banco-de-teste' };
  return { useSQLiteContext: () => banco };
});
jest.mock('@/database/dadosLocais', () => ({ limparDadosLocais: jest.fn() }));
jest.mock('@/services/api', () => ({ aoExpirarSessao: jest.fn(), definirToken: jest.fn() }));
jest.mock('@/services/authService', () => ({ autenticarPsicologo: jest.fn(), cadastrarPsicologo: jest.fn() }));
jest.mock('@/services/sessao', () => ({
  esquecerToken: jest.fn(),
  lerSessao: jest.fn(),
  limparSessao: jest.fn(),
  salvarSessao: jest.fn(),
}));
jest.mock('@/services/sincronizacao', () => ({ sincronizarTudo: jest.fn() }));

const ana = { id: 'ps1', nome: 'Ana', email: 'ana@exemplo.com' };
const bia = { id: 'ps2', nome: 'Bia', email: 'bia@exemplo.com' };
const login = { email: 'ana@exemplo.com', senha: 'senha1234' };

let contexto: ReturnType<typeof useAuth>;
let expirarSessao: () => void;

function Espiao() {
  contexto = useAuth();
  if (contexto.carregando) return <Text>carregando</Text>;
  return <Text>{contexto.psicologo ? `logado: ${contexto.psicologo.nome}` : 'deslogado'}</Text>;
}

const abrirApp = async () => {
  await render(<AuthProvider><Espiao /></AuthProvider>);
  await waitFor(() => expect(screen.queryByText('carregando')).toBeNull());
};

beforeEach(() => {
  jest.mocked(aoExpirarSessao).mockImplementation((ouvinte) => {
    expirarSessao = ouvinte;
    return () => undefined;
  });
  jest.mocked(lerSessao).mockResolvedValue(null);
});

test('reabrir o app com a sessão salva entra direto e sincroniza', async () => {
  jest.mocked(lerSessao).mockResolvedValue({ psicologo: ana, token: 'abc' });

  await abrirApp();

  expect(screen.getByText('logado: Ana')).toBeTruthy();
  expect(definirToken).toHaveBeenCalledWith('abc');
  expect(sincronizarTudo).toHaveBeenCalled();
  expect(contexto.sessaoExpirada).toBe(false);
});

test('sessão sem token pede login de novo, avisando que expirou', async () => {
  jest.mocked(lerSessao).mockResolvedValue({ psicologo: ana, token: null });

  await abrirApp();

  expect(screen.getByText('deslogado')).toBeTruthy();
  expect(contexto.sessaoExpirada).toBe(true);
  expect(sincronizarTudo).not.toHaveBeenCalled();
});

test('primeira vez no app: sem sessão e sem aviso de expiração', async () => {
  await abrirApp();

  expect(screen.getByText('deslogado')).toBeTruthy();
  expect(contexto.sessaoExpirada).toBe(false);
});

test('quando o token vence, sai sem apagar o que foi registrado sem internet', async () => {
  jest.mocked(lerSessao).mockResolvedValue({ psicologo: ana, token: 'abc' });
  await abrirApp();

  await act(() => expirarSessao());

  expect(await screen.findByText('deslogado')).toBeTruthy();
  expect(contexto.sessaoExpirada).toBe(true);
  expect(esquecerToken).toHaveBeenCalled();
  expect(limparSessao).not.toHaveBeenCalled();
  expect(limparDadosLocais).not.toHaveBeenCalled();
});

test('entrar de novo com a mesma conta mantém os dados locais', async () => {
  jest.mocked(lerSessao).mockResolvedValue({ psicologo: ana, token: null });
  jest.mocked(autenticarPsicologo).mockResolvedValue({ psicologo: ana, token: 'novo' });
  await abrirApp();

  await act(() => contexto.entrar(login));

  expect(screen.getByText('logado: Ana')).toBeTruthy();
  expect(limparDadosLocais).not.toHaveBeenCalled();
  expect(salvarSessao).toHaveBeenCalledWith(ana, 'novo');
  expect(definirToken).toHaveBeenLastCalledWith('novo');
  expect(contexto.sessaoExpirada).toBe(false);
  expect(sincronizarTudo).toHaveBeenCalled();
});

test('entrar com outra conta apaga os dados locais da anterior antes', async () => {
  jest.mocked(lerSessao).mockResolvedValue({ psicologo: ana, token: null });
  jest.mocked(autenticarPsicologo).mockResolvedValue({ psicologo: bia, token: 'da-bia' });
  await abrirApp();

  await act(() => contexto.entrar({ email: 'bia@exemplo.com', senha: 'senha1234' }));

  expect(screen.getByText('logado: Bia')).toBeTruthy();
  expect(limparDadosLocais).toHaveBeenCalledTimes(1);
  expect(jest.mocked(limparDadosLocais).mock.invocationCallOrder[0])
    .toBeLessThan(jest.mocked(salvarSessao).mock.invocationCallOrder[0]);
});

test('cadastrar uma conta nova depois de outra sessão apaga os dados locais', async () => {
  jest.mocked(lerSessao).mockResolvedValue({ psicologo: ana, token: null });
  jest.mocked(cadastrarPsicologo).mockResolvedValue({ psicologo: bia, token: 'da-bia' });
  await abrirApp();

  await act(() => contexto.cadastrar({ nome: 'Bia', email: 'bia@exemplo.com', senha: 'senha1234' }));

  expect(screen.getByText('logado: Bia')).toBeTruthy();
  expect(limparDadosLocais).toHaveBeenCalledTimes(1);
});

test('login recusado não muda nada', async () => {
  jest.mocked(autenticarPsicologo).mockRejectedValue(new Error('E-mail ou senha inválidos.'));
  await abrirApp();

  await act(() => expect(contexto.entrar(login)).rejects.toThrow('E-mail ou senha inválidos.'));

  expect(screen.getByText('deslogado')).toBeTruthy();
  expect(salvarSessao).not.toHaveBeenCalled();
  expect(definirToken).not.toHaveBeenCalled();
});

test('sair apaga os dados locais, a sessão e o token', async () => {
  jest.mocked(lerSessao).mockResolvedValue({ psicologo: ana, token: 'abc' });
  await abrirApp();

  await act(() => contexto.sair());

  expect(screen.getByText('deslogado')).toBeTruthy();
  expect(limparDadosLocais).toHaveBeenCalled();
  expect(limparSessao).toHaveBeenCalled();
  expect(definirToken).toHaveBeenLastCalledWith(null);
  expect(contexto.sessaoExpirada).toBe(false);
});
