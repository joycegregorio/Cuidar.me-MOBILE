import { ApiError, requisicaoApi } from '@/services/api';
import { AuthError, autenticarPsicologo, cadastrarPsicologo } from '@/services/authService';

jest.mock('@/services/api', () => ({
  ...jest.requireActual('@/services/api'),
  requisicaoApi: jest.fn(),
}));

const requisicao = jest.mocked(requisicaoApi);

const respostaDoServidor = { lookupId: 'ps1', nome: 'Ana', email: 'ana@exemplo.com', token: 'abc' };

const erroDe = (promessa: Promise<unknown>) => promessa.then(
  () => { throw new Error('deveria ter falhado'); },
  (erro: AuthError) => erro,
);

describe('login', () => {
  test('normaliza o e-mail e devolve o psicólogo com o token', async () => {
    requisicao.mockResolvedValue(respostaDoServidor);

    const acesso = await autenticarPsicologo({ email: '  Ana@Exemplo.com ', senha: 'senha1234' });

    expect(requisicao).toHaveBeenCalledWith('POST', '/psicologos/login', { email: 'ana@exemplo.com', senha: 'senha1234' });
    expect(acesso).toEqual({ psicologo: { id: 'ps1', nome: 'Ana', email: 'ana@exemplo.com' }, token: 'abc' });
  });

  test('campos vazios nem chegam ao servidor', async () => {
    const erro = await erroDe(autenticarPsicologo({ email: ' ', senha: '' }));

    expect(erro).toBeInstanceOf(AuthError);
    expect(erro.erros).toEqual({ email: 'Informe o e-mail', senha: 'Informe a senha' });
    expect(requisicao).not.toHaveBeenCalled();
  });

  test('senha errada', async () => {
    requisicao.mockRejectedValue(new ApiError(401, 'Email ou senha inválidos.'));

    const erro = await erroDe(autenticarPsicologo({ email: 'ana@exemplo.com', senha: 'errada123' }));

    expect(erro.message).toBe('E-mail ou senha inválidos.');
  });

  test('sem internet', async () => {
    requisicao.mockRejectedValue(new ApiError(0, 'Sem conexão'));

    const erro = await erroDe(autenticarPsicologo({ email: 'ana@exemplo.com', senha: 'senha1234' }));

    expect(erro.message).toBe('Sem conexão com o servidor. É preciso estar conectado à internet para entrar ou se cadastrar.');
  });

  test('erro no servidor', async () => {
    requisicao.mockRejectedValue(new ApiError(500, 'Erro 500 no servidor.'));

    const erro = await erroDe(autenticarPsicologo({ email: 'ana@exemplo.com', senha: 'senha1234' }));

    expect(erro.message).toBe('O servidor está com problemas. Tente novamente em instantes.');
  });

  test('erro que não veio da API é repassado', async () => {
    requisicao.mockRejectedValue(new Error('A variável de ambiente EXPO_PUBLIC_API_URL não está definida.'));

    await expect(autenticarPsicologo({ email: 'ana@exemplo.com', senha: 'senha1234' })).rejects.not.toBeInstanceOf(AuthError);
  });
});

describe('cadastro', () => {
  const form = { nome: ' Ana ', email: 'ANA@exemplo.com', senha: 'senha1234' };

  test('envia os dados limpos e devolve o psicólogo com o token', async () => {
    requisicao.mockResolvedValue(respostaDoServidor);

    const acesso = await cadastrarPsicologo(form);

    expect(requisicao).toHaveBeenCalledWith('POST', '/psicologos/cadastrar', { nome: 'Ana', email: 'ana@exemplo.com', senha: 'senha1234' });
    expect(acesso.token).toBe('abc');
  });

  test('senha fraca nem chega ao servidor', async () => {
    const erro = await erroDe(cadastrarPsicologo({ ...form, senha: 'abcdefgh' }));

    expect(erro.erros.senha).toBe('A senha precisa de 8 ou mais caracteres, com letras e números');
    expect(requisicao).not.toHaveBeenCalled();
  });

  test('e-mail já cadastrado aparece no campo de e-mail', async () => {
    requisicao.mockRejectedValue(new ApiError(409, 'Conflito'));

    const erro = await erroDe(cadastrarPsicologo(form));

    expect(erro.message).toBe('Já existe um profissional cadastrado com este e-mail.');
    expect(erro.erros).toEqual({ email: 'Já existe um profissional cadastrado com este e-mail.' });
  });

  test('dados recusados pelo servidor trazem os erros por campo', async () => {
    requisicao.mockRejectedValue(new ApiError(400, 'Dados inválidos', { email: 'E-mail inválido.' }));

    const erro = await erroDe(cadastrarPsicologo(form));

    expect(erro.message).toBe('Corrija os campos destacados.');
    expect(erro.erros).toEqual({ email: 'E-mail inválido.' });
  });
});
