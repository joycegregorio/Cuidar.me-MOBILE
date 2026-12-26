import type { SQLiteDatabase } from 'expo-sqlite';

import { filaRepository } from '@/database/filaRepository';
import { ApiError, requisicaoApi, temToken } from '@/services/api';
import { baixarDados } from '@/services/baixarDados';
import { lerSessao } from '@/services/sessao';
import { aoMudarFila, sincronizarFila, sincronizarTudo } from '@/services/sincronizacao';
import type { EntidadeFila, ItemFila, OperacaoFila } from '@/types/fila';

jest.mock('@/database/filaRepository', () => ({
  filaRepository: {
    proximoPendente: jest.fn(),
    remover: jest.fn(),
    registrarTentativa: jest.fn(),
    marcarErro: jest.fn(),
  },
}));

jest.mock('@/services/api', () => ({
  ...jest.requireActual('@/services/api'),
  requisicaoApi: jest.fn(),
  temToken: jest.fn(),
}));

jest.mock('@/services/baixarDados', () => ({ baixarDados: jest.fn() }));

jest.mock('@/services/sessao', () => ({ lerSessao: jest.fn() }));

const db = {} as SQLiteDatabase;
const fila = jest.mocked(filaRepository);
const requisicao = jest.mocked(requisicaoApi);

let itens: ItemFila[];
let proximoId: number;

const enfileirar = (entidade: EntidadeFila, operacao: OperacaoFila, entidadeId: string, payload?: unknown) => {
  const item: ItemFila = {
    id: proximoId++,
    entidade,
    operacao,
    entidadeId,
    payload: payload === undefined ? null : JSON.stringify(payload),
    criadoEm: '2026-12-01T10:00:00.000Z',
    tentativas: 0,
    erro: null,
  };
  itens.push(item);
  return item;
};

const pendentes = () => itens.filter((item) => item.erro === null);

beforeEach(() => {
  itens = [];
  proximoId = 1;
  jest.mocked(temToken).mockReturnValue(true);
  fila.proximoPendente.mockImplementation(async () => pendentes()[0] ?? null);
  fila.remover.mockImplementation(async (_db, id) => {
    itens = itens.filter((item) => item.id !== id);
  });
  fila.registrarTentativa.mockImplementation(async (_db, id) => {
    const item = itens.find((i) => i.id === id);
    if (item) item.tentativas += 1;
  });
  fila.marcarErro.mockImplementation(async (_db, id, mensagem) => {
    const item = itens.find((i) => i.id === id);
    if (item) item.erro = mensagem;
  });
  requisicao.mockResolvedValue(undefined);
});

test('envia cada operação para a rota certa, em ordem, e esvazia a fila', async () => {
  enfileirar('paciente', 'CRIAR', 'pa1', { psicologoId: 'ps1', lookupId: 'pa1', nome: 'Maria' });
  enfileirar('atendimento', 'CRIAR', 'at1', { pacienteId: 'pa1', lookupId: 'at1', localidade: 'Online' });
  enfileirar('paciente', 'ATUALIZAR', 'pa1', { nome: 'Maria Souza' });
  enfileirar('atendimento', 'ATUALIZAR', 'at1', { status: 'CONCLUIDO' });
  enfileirar('paciente', 'EXCLUIR', 'pa1');

  await sincronizarFila(db);

  expect(requisicao.mock.calls).toEqual([
    ['POST', '/psicologos/cadastrar-pacientes/ps1', { lookupId: 'pa1', nome: 'Maria' }],
    ['POST', '/pacientes/cadastrar-atendimentos/pa1', { lookupId: 'at1', localidade: 'Online' }],
    ['PATCH', '/pacientes/atualizar/pa1', { nome: 'Maria Souza' }],
    ['PATCH', '/atendimentos/atualizar/at1', { status: 'CONCLUIDO' }],
    ['DELETE', '/pacientes/remover/pa1', undefined],
  ]);
  expect(itens).toEqual([]);
});

test.each([
  ['sem conexão', new ApiError(0, 'Sem conexão')],
  ['erro no servidor', new ApiError(500, 'Erro 500 no servidor.')],
  ['sessão expirada', new ApiError(401, 'Sua sessão expirou.')],
])('%s: guarda o item, soma uma tentativa e para', async (_caso, erro) => {
  enfileirar('paciente', 'ATUALIZAR', 'pa1', { nome: 'Maria' });
  enfileirar('paciente', 'ATUALIZAR', 'pa2', { nome: 'João' });
  requisicao.mockRejectedValueOnce(erro);

  await sincronizarFila(db);

  expect(requisicao).toHaveBeenCalledTimes(1);
  expect(itens.map((i) => [i.entidadeId, i.tentativas, i.erro])).toEqual([
    ['pa1', 1, null],
    ['pa2', 0, null],
  ]);
});

test('erro que reenviar não resolve: marca o item e segue para o próximo', async () => {
  enfileirar('paciente', 'CRIAR', 'pa1', { psicologoId: 'ps1', cpf: '123' });
  enfileirar('paciente', 'ATUALIZAR', 'pa2', { nome: 'João' });
  requisicao.mockRejectedValueOnce(new ApiError(409, 'Já existe um paciente cadastrado com este CPF.'));

  await sincronizarFila(db);

  expect(requisicao).toHaveBeenCalledTimes(2);
  expect(itens).toEqual([
    expect.objectContaining({ entidadeId: 'pa1', erro: 'Já existe um paciente cadastrado com este CPF.' }),
  ]);
});

test('operação desconhecida é marcada com erro e não trava a fila', async () => {
  enfileirar('atendimento', 'EXCLUIR', 'at1');
  enfileirar('paciente', 'EXCLUIR', 'pa1');

  await sincronizarFila(db);

  expect(itens).toEqual([
    expect.objectContaining({ entidadeId: 'at1', erro: 'Operação não suportada: atendimento:EXCLUIR' }),
  ]);
  expect(requisicao).toHaveBeenCalledWith('DELETE', '/pacientes/remover/pa1', undefined);
});

test('sem login, não envia nada e mantém a fila', async () => {
  jest.mocked(temToken).mockReturnValue(false);
  enfileirar('paciente', 'EXCLUIR', 'pa1');

  await sincronizarFila(db);

  expect(fila.proximoPendente).not.toHaveBeenCalled();
  expect(requisicao).not.toHaveBeenCalled();
  expect(itens).toHaveLength(1);
});

test('avisa quem acompanha a fila quando o envio termina', async () => {
  const ouvinte = jest.fn();
  const cancelar = aoMudarFila(ouvinte);
  enfileirar('paciente', 'EXCLUIR', 'pa1');

  await sincronizarFila(db);
  cancelar();
  await sincronizarFila(db);

  expect(ouvinte).toHaveBeenCalledTimes(1);
});

test('pedido feito durante um envio é atendido logo depois', async () => {
  enfileirar('paciente', 'EXCLUIR', 'pa1');
  let liberar: () => void = () => undefined;
  requisicao.mockImplementationOnce(() => new Promise((resolve) => {
    liberar = () => resolve(undefined);
  }));

  const primeiro = sincronizarFila(db);
  await Promise.resolve();
  enfileirar('paciente', 'EXCLUIR', 'pa2');
  await sincronizarFila(db);
  liberar();
  await primeiro;

  expect(requisicao.mock.calls.map((chamada) => chamada[1])).toEqual([
    '/pacientes/remover/pa1',
    '/pacientes/remover/pa2',
  ]);
  expect(itens).toEqual([]);
});

describe('sincronizarTudo', () => {
  const sessao = { psicologo: { id: 'ps1', nome: 'Ana', email: 'ana@exemplo.com' }, token: 'abc' };

  test('envia a fila e depois baixa os dados do psicólogo logado', async () => {
    jest.mocked(lerSessao).mockResolvedValue(sessao);
    enfileirar('paciente', 'EXCLUIR', 'pa1');

    await sincronizarTudo(db);

    expect(requisicao).toHaveBeenCalledTimes(1);
    expect(baixarDados).toHaveBeenCalledWith(db, 'ps1');
  });

  test('sem login, não baixa nada', async () => {
    jest.mocked(lerSessao).mockResolvedValue(sessao);
    jest.mocked(temToken).mockReturnValue(false);

    await sincronizarTudo(db);

    expect(baixarDados).not.toHaveBeenCalled();
  });

  test('falha ao baixar não derruba o app', async () => {
    jest.mocked(lerSessao).mockResolvedValue(sessao);
    jest.mocked(baixarDados).mockRejectedValueOnce(new Error('sem conexão'));
    const aviso = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(sincronizarTudo(db)).resolves.toBeUndefined();

    expect(aviso).toHaveBeenCalled();
    aviso.mockRestore();
  });
});
