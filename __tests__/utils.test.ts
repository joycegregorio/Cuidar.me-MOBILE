import { formatarDiaMes, juntarDataHorario, separarDataHorario, somarDias } from '@/utils/data';
import { emailValido, senhaForte, validarCadastro } from '@/utils/validacaoPsicologo';

describe('datas', () => {
  test.each([
    ['2026-12-31', 1, '2027-01-01'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2028-02-28', 1, '2028-02-29'],
  ])('%s somando %i dia(s) dá %s', (data, dias, esperado) => {
    expect(somarDias(data, dias)).toBe(esperado);
  });

  test('junta e separa data e horário', () => {
    const dataHora = juntarDataHorario('2026-12-01', '14:30');

    expect(dataHora).toBe('2026-12-01T14:30:00');
    expect(separarDataHorario(dataHora)).toEqual({ data: '2026-12-01', horario: '14:30' });
  });

  test('formata dia e mês', () => {
    expect(formatarDiaMes('2026-12-01')).toBe('01/12');
  });
});

describe('validação do psicólogo', () => {
  test.each(['ana@exemplo.com', ' ana@exemplo.com.br '])('aceita o e-mail %s', (email) => {
    expect(emailValido(email)).toBe(true);
  });

  test.each(['ana', 'ana@', 'ana@exemplo', 'a na@exemplo.com'])('recusa o e-mail %s', (email) => {
    expect(emailValido(email)).toBe(false);
  });

  test.each([
    ['senha1234', true],
    ['abcdefgh', false],
    ['12345678', false],
    ['abc123', false],
  ])('senha %s forte: %s', (senha, forte) => {
    expect(senhaForte(senha)).toBe(forte);
  });

  test('cadastro vazio aponta todos os campos', () => {
    expect(validarCadastro({ nome: ' ', email: '', senha: '' })).toEqual({
      nome: 'Informe o nome completo',
      email: 'Informe o e-mail',
      senha: 'Informe a senha',
    });
  });

  test('cadastro válido não tem erros', () => {
    expect(validarCadastro({ nome: 'Ana', email: 'ana@exemplo.com', senha: 'senha1234' })).toEqual({});
  });
});
