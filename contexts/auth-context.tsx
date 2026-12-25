import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { limparDadosLocais } from '@/database/dadosLocais';
import { aoExpirarSessao, definirToken } from '@/services/api';
import { autenticarPsicologo, cadastrarPsicologo, type Acesso } from '@/services/authService';
import { esquecerToken, limparSessao, lerSessao, salvarSessao } from '@/services/sessao';
import { sincronizarTudo } from '@/services/sincronizacao';
import type { LoginForm, Psicologo, PsicologoCadastroForm } from '@/types/psicologo';

interface AuthContextValue {
  psicologo: Psicologo | null;
  carregando: boolean;
  sessaoExpirada: boolean;
  cadastrar: (form: PsicologoCadastroForm) => Promise<void>;
  entrar: (form: LoginForm) => Promise<void>;
  sair: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const [psicologo, setPsicologo] = useState<Psicologo | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [sessaoExpirada, setSessaoExpirada] = useState(false);
  const ultimoPsicologoId = useRef<string | null>(null);

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const salvo = await lerSessao();
        if (!ativo) return;
        ultimoPsicologoId.current = salvo?.psicologo.id ?? null;
        if (salvo?.token) {
          definirToken(salvo.token);
          setPsicologo(salvo.psicologo);
          sincronizarTudo(db);
        } else {
          setPsicologo(null);
          setSessaoExpirada(Boolean(salvo));
        }
      } catch {
        if (ativo) setPsicologo(null);
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [db]);

  useEffect(() => aoExpirarSessao(() => {
    esquecerToken();
    setSessaoExpirada(true);
    setPsicologo(null);
  }), []);

  const iniciarSessao = async ({ psicologo: novo, token }: Acesso) => {
    if (ultimoPsicologoId.current && ultimoPsicologoId.current !== novo.id) {
      await limparDadosLocais(db);
    }
    await salvarSessao(novo, token);
    definirToken(token);
    ultimoPsicologoId.current = novo.id;
    setSessaoExpirada(false);
    setPsicologo(novo);
  };

  const cadastrar = async (form: PsicologoCadastroForm) => {
    await iniciarSessao(await cadastrarPsicologo(form));
  };

  const entrar = async (form: LoginForm) => {
    await iniciarSessao(await autenticarPsicologo(form));
    sincronizarTudo(db);
  };

  const sair = async () => {
    await limparDadosLocais(db);
    await limparSessao();
    definirToken(null);
    ultimoPsicologoId.current = null;
    setSessaoExpirada(false);
    setPsicologo(null);
  };

  return (
    <AuthContext value={{ psicologo, carregando, sessaoExpirada, cadastrar, entrar, sair }}>
      {children}
    </AuthContext>
  );
}

export function useAuth(): AuthContextValue {
  const contexto = useContext(AuthContext);
  if (!contexto) throw new Error('useAuth deve ser usado dentro de um AuthProvider.');
  return contexto;
}
