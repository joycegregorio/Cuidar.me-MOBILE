type ModuloApi = typeof import('@/services/api');

const URL_API = 'http://api.teste/cuidarme/api';

const resposta = (status: number, corpo?: unknown) => ({
  status,
  ok: status >= 200 && status < 300,
  json: corpo === undefined ? () => Promise.reject(new Error('sem corpo')) : () => Promise.resolve(corpo),
});

type ErroApi = InstanceType<ModuloApi['ApiError']>;

const falha = (promessa: Promise<unknown>) => promessa.then(
  () => {
    throw new Error('a requisição deveria ter falhado');
  },
  (erro: unknown) => erro as ErroApi,
);

let api: ModuloApi;
let fetchMock: jest.Mock;

const cabecalhosEnviados = (chamada = 0) => fetchMock.mock.calls[chamada][1].headers as Record<string, string>;

beforeEach(() => {
  jest.resetModules();
  process.env.EXPO_PUBLIC_API_URL = URL_API;
  fetchMock = jest.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  api = require('@/services/api');
});

test('envia o corpo em JSON e devolve a resposta', async () => {
  fetchMock.mockResolvedValue(resposta(201, { lookupId: 'p1' }));

  const dados = await api.requisicaoApi('POST', '/pacientes', { nome: 'Maria' });

  expect(dados).toEqual({ lookupId: 'p1' });
  expect(fetchMock).toHaveBeenCalledWith(`${URL_API}/pacientes`, expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ nome: 'Maria' }),
  }));
  expect(cabecalhosEnviados()['Content-Type']).toBe('application/json');
});

test('204 devolve vazio', async () => {
  fetchMock.mockResolvedValue(resposta(204));

  await expect(api.requisicaoApi('DELETE', '/pacientes/remover/p1')).resolves.toBeUndefined();
});

test('envia o token quando há sessão', async () => {
  fetchMock.mockResolvedValue(resposta(200, []));
  api.definirToken('abc');

  await api.requisicaoApi('GET', '/psicologos/pacientes/1');

  expect(cabecalhosEnviados().Authorization).toBe('Bearer abc');
});

test('sem sessão, não envia token', async () => {
  fetchMock.mockResolvedValue(resposta(200, []));

  await api.requisicaoApi('GET', '/psicologos/pacientes/1');

  expect(cabecalhosEnviados().Authorization).toBeUndefined();
});

test('login e cadastro nunca levam token', async () => {
  fetchMock.mockResolvedValue(resposta(200, {}));
  api.definirToken('abc');

  await api.requisicaoApi('POST', '/psicologos/login', {});
  await api.requisicaoApi('POST', '/psicologos/cadastrar', {});

  expect(cabecalhosEnviados(0).Authorization).toBeUndefined();
  expect(cabecalhosEnviados(1).Authorization).toBeUndefined();
});

test('token recusado: avisa a expiração uma vez, esquece o token e pede nova tentativa depois', async () => {
  fetchMock.mockResolvedValue(resposta(401, { detail: 'Sessão inválida ou expirada.' }));
  const aoExpirar = jest.fn();
  api.aoExpirarSessao(aoExpirar);
  api.definirToken('vencido');

  const erro = await falha(api.requisicaoApi('GET', '/psicologos/pacientes/1'));
  await api.requisicaoApi('GET', '/psicologos/pacientes/1').catch(() => undefined);

  expect(erro).toBeInstanceOf(api.ApiError);
  expect(erro.status).toBe(401);
  expect(erro.message).toBe('Sua sessão expirou. Entre de novo para continuar.');
  expect(erro.podeTentarNovamente).toBe(true);
  expect(aoExpirar).toHaveBeenCalledTimes(1);
  expect(api.temToken()).toBe(false);
});

test('senha errada no login não é tratada como sessão expirada', async () => {
  fetchMock.mockResolvedValue(resposta(401, { detail: 'Email ou senha inválidos.' }));
  const aoExpirar = jest.fn();
  api.aoExpirarSessao(aoExpirar);

  const erro = await falha(api.requisicaoApi('POST', '/psicologos/login', {}));

  expect(erro.status).toBe(401);
  expect(erro.message).toBe('Email ou senha inválidos.');
  expect(aoExpirar).not.toHaveBeenCalled();
});

test('quem cancela o aviso de expiração não é mais chamado', async () => {
  fetchMock.mockResolvedValue(resposta(401, {}));
  const aoExpirar = jest.fn();
  const cancelar = api.aoExpirarSessao(aoExpirar);
  cancelar();
  api.definirToken('vencido');

  await api.requisicaoApi('GET', '/psicologos/pacientes/1').catch(() => undefined);

  expect(aoExpirar).not.toHaveBeenCalled();
});

test('erro do servidor traz a mensagem e os erros por campo', async () => {
  fetchMock.mockResolvedValue(resposta(400, { detail: 'Dados inválidos.', erros: { cpf: 'CPF inválido' } }));

  const erro = await falha(api.requisicaoApi('POST', '/pacientes', {}));

  expect(erro.status).toBe(400);
  expect(erro.message).toBe('Dados inválidos.');
  expect(erro.erros).toEqual({ cpf: 'CPF inválido' });
  expect(erro.podeTentarNovamente).toBe(false);
});

test('erro sem corpo usa uma mensagem padrão', async () => {
  fetchMock.mockResolvedValue(resposta(503));

  const erro = await falha(api.requisicaoApi('GET', '/x'));

  expect(erro.message).toBe('Erro 503 no servidor.');
  expect(erro.podeTentarNovamente).toBe(true);
});

test.each([
  [403, false],
  [404, false],
  [409, false],
  [500, true],
])('status %i pode ser tentado de novo: %s', async (status, podeTentar) => {
  fetchMock.mockResolvedValue(resposta(status, {}));

  const erro = await falha(api.requisicaoApi('GET', '/x'));

  expect(erro.podeTentarNovamente).toBe(podeTentar);
});

test('sem conexão vira erro 0, que pode ser tentado de novo', async () => {
  fetchMock.mockRejectedValue(new TypeError('Network request failed'));

  const erro = await falha(api.requisicaoApi('GET', '/x'));

  expect(erro.status).toBe(0);
  expect(erro.message).toBe('Não foi possível conectar ao servidor. Verifique sua conexão com a internet.');
  expect(erro.podeTentarNovamente).toBe(true);
});

test('sem o endereço da API, avisa como configurar', async () => {
  jest.resetModules();
  delete process.env.EXPO_PUBLIC_API_URL;
  const semEndereco: ModuloApi = require('@/services/api');

  await expect(semEndereco.requisicaoApi('GET', '/x')).rejects.toThrow('EXPO_PUBLIC_API_URL');
  expect(fetchMock).not.toHaveBeenCalled();
});
