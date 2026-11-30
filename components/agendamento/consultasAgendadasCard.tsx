import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { useAoBaixarDados } from '@/hooks/use-ao-baixar-dados';
import { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import RemarcarAgendamentoCard from '@/components/agendamento/remarcarAgendamentoCard';
import {
  HorarioOcupadoError,
  atualizarAgendamento,
  atualizarStatusAgendamento,
  listarAgendamentos,
} from '@/database/agendamentoRepository';
import { STATUS_TEXTO, type AgendamentoComPaciente, type StatusAgendamento } from '@/types/agendamento';
import EstadoVazio from '../ui/estadoVazio';

const STATUS_LABELS: Record<StatusAgendamento, { fundo: string; texto: string }> = {
  AGENDADO: { fundo: '#FEF3C7', texto: '#92400E' },
  CONCLUIDO: { fundo: '#DBEAFE', texto: '#1E40AF' },
  CANCELADO: { fundo: '#FEE2E2', texto: '#991B1B' },
  REMARCADO: { fundo: '#F3E8FF', texto: '#6B21A8' },
};

type FiltroPorStatus = StatusAgendamento | 'TODOS';

const FILTROS: {valor: FiltroPorStatus; label: string} [] = [
  {valor: 'TODOS', label: 'Todas'},
  {valor: 'AGENDADO', label: 'Agendadas'},
  {valor: 'REMARCADO', label: 'Remarcadas'},
  {valor: 'CONCLUIDO', label: 'Concluídas'},
  {valor: 'CANCELADO', label: 'Canceladas'},
];

const formatarData = (data: string) => {
  const [ano, mes, dia] = data.split('-');
  return `${dia}/${mes}/${ano}`;
};

export default function ConsultasAgendadasCard() {
  const db = useSQLiteContext();
  const [consultas, setConsultas] = useState<AgendamentoComPaciente[]>([]);
  
  const [remarcandoConsultaId, setRemarcandoConsultaId] = useState<string | null>(null);
  const [filtrarStatus, setFiltrarStatus] = useState<FiltroPorStatus>('TODOS');

  const consultasFiltradas = useMemo(
    () => (filtrarStatus === 'TODOS' ? consultas : consultas.filter((c) => c.status === filtrarStatus)),
    [consultas, filtrarStatus]
  );

  const carregar = useCallback(async () => {
    try {
      setConsultas(await listarAgendamentos(db));
    } catch (error) {
      console.error('Erro ao buscar agendamentos:', error);
    }
  }, [db]);

  useAoBaixarDados(carregar);

  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar])
  );

  const mudarStatus = async (id: string, status: StatusAgendamento, mensagem: string) => {
    try {
      await atualizarStatusAgendamento(db, id, status);
      setConsultas((atuais) => atuais.map((c) => (c.id === id ? {...c, status} : c)));
      Alert.alert('Sucesso', mensagem);
    } catch (error) {
        console.error('Erro ao atualizar o status: ', error);
        Alert.alert('Erro', 'Não foi possível atualizar o agendamento. Tente novamente!');
    }
  };

  const handleConcluir = (id: string) => Alert.alert('Consulta concluída', 'Marcar esta consulta como concluída?', [
    {text: 'Não', style: 'cancel'},
    {text: 'Sim', onPress: () => mudarStatus(id, 'CONCLUIDO', 'Consulta marcada como concluída!')},
  ])

  const handleCancelarConsulta = (id: string) => Alert.alert('Cancelar consulta', 'Tem certeza que deseja cancelar esta consulta?', [
    {text: 'Não', style: 'cancel'},
    {text: 'Sim, cancelar', style: 'destructive', onPress: () => mudarStatus(id, 'CANCELADO', 'Consulta cancelada com sucesso!')}
  ])

  const handleSalvarRemarcacao = async (
    id: string,
    novosDados: { data: string; horario: string; localidade: string }
  ) => {
    const consulta = consultas.find((c) => c.id === id);
    if (!consulta) return;

    try {
      await atualizarAgendamento(db, id, {
        pacienteId: consulta.pacienteId,
        data: novosDados.data,
        horario: novosDados.horario,
        localidade: novosDados.localidade,
        status: 'REMARCADO',
      });
      await carregar();
      setRemarcandoConsultaId(null);
      Alert.alert('Sucesso', 'Consulta remarcada com sucesso!');
    } catch (error) {
      if (error instanceof HorarioOcupadoError) {
        Alert.alert('Horário indisponível', error.message);
        return;
      }
      console.error('Erro ao remarcar a consulta:', error);
      Alert.alert('Erro', 'Não foi possível remarcar a consulta.');
    }
  };

  const renderConsulta = ({ item: consulta }: { item: AgendamentoComPaciente }) => {
    const online = consulta.localidade === 'Online';
    const cor = STATUS_LABELS[consulta.status] ?? STATUS_LABELS.AGENDADO;
    const encerrada = consulta.status === 'CANCELADO' || consulta.status === 'CONCLUIDO';

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.pacienteNome}>
            {consulta.paciente ? consulta.paciente.nome : 'Paciente não encontrado'}
          </Text>
          <View style={[styles.statusBadge, { backgroundColor: cor.fundo }]}>
            <Text style={[styles.statusTexto, { color: cor.texto }]}>{STATUS_TEXTO[consulta.status] ?? consulta.status}</Text>
          </View>
        </View>

        <View style={styles.cardBody}>
          <View style={styles.linha}>
            <Ionicons name="calendar-outline" size={16} color="#666" />
            <Text style={styles.linhaTexto}>{formatarData(consulta.data)}</Text>
          </View>
          <View style={styles.linha}>
            <Ionicons name="time-outline" size={16} color="#666" />
            <Text style={styles.linhaTexto}>{consulta.horario}</Text>
          </View>
          <View style={styles.linha}>
            <Ionicons name={online ? 'videocam-outline' : 'map-outline'} size={16} color="#666" />
            <Text style={styles.linhaTexto}>{consulta.localidade}</Text>
            <View style={styles.tipoBadge}>
              <Text style={styles.tipoBadgeTexto}>{online ? 'Online' : 'Presencial'}</Text>
            </View>
          </View>
        </View>

        {!encerrada && (
          <View style={styles.cardFooter}>
            <Pressable
              style={[styles.footerBotao, styles.footerBotaoPrimario, styles.footerBotaoCheio]}
              onPress={() => handleConcluir(consulta.id)}
            >
              <Text style={[styles.footerBotaoTexto, styles.footerBotaoTextoPrimario]}>Marcar como concluída</Text>
            </Pressable>

            <Pressable style={styles.footerBotao} onPress={() => setRemarcandoConsultaId(consulta.id)}>
              <Text style={styles.footerBotaoTexto}>Remarcar</Text>
            </Pressable>

            <Pressable style={styles.footerBotao} onPress={() => handleCancelarConsulta(consulta.id)}>
              <Text style={styles.footerBotaoTexto}>Cancelar</Text>
            </Pressable>
          </View>
        )}
      </View>
    );
  };

  const consultaRemarcando = consultas.find((c) => c.id === remarcandoConsultaId) ?? null;

  return (
    <View style={styles.wrapper}>
      <FlatList
        style={styles.lista}
        data={consultasFiltradas}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderConsulta}
        contentContainerStyle={styles.container}
        ListHeaderComponent={
          <View>
            <View style={styles.tituloLinha}>
              <Text style={styles.titulo}>Consultas Agendadas</Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filtrosContainer}
            >
              {FILTROS.map((f) => {
                const ativo = filtrarStatus === f.valor;
                return (
                  <Pressable
                    key={f.valor}
                    style={[styles.chip, ativo && styles.chipAtivo]}
                    onPress={() => setFiltrarStatus(f.valor)}
                  >
                    <Text style={[styles.chipTexto, ativo && styles.chipTextoAtivo]}>{f.label}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          <EstadoVazio
            icone="calendar-outline"
            mensagem={filtrarStatus === 'TODOS' ? 'Nenhuma consulta agendada,' : 'Nenhuma consulta com este status'}
          />
        }
      />

      <RemarcarAgendamentoCard
        key={consultaRemarcando?.id ?? 'nenhuma'}
        consulta={consultaRemarcando}
        onSalvar={handleSalvarRemarcacao}
        onCancelar={() => setRemarcandoConsultaId(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { flex: 1 },
  lista: { flex: 1, marginTop: 16 },
  container: {
    marginBottom: 24,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    gap: 16,
  },
  tituloLinha: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 8,
  },
  titulo: { 
    color: '#a755f7', 
    fontSize: 20, 
    fontWeight: 'bold', 
  },
  filtrosContainer: {
  gap: 8,
  paddingVertical: 12,
  },
  chip: {
    borderWidth: 1,
    borderColor: '#a755f7',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  chipAtivo: {
    backgroundColor: '#a755f7',
  },
  chipTexto: {
    color: '#a755f7',
    fontSize: 13,
    fontWeight: '600',
  },
  chipTextoAtivo: {
    color: '#fff',
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 16,
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  pacienteNome: { 
    flex: 1, 
    fontSize: 16, 
    fontWeight: 'bold', 
  },
  statusBadge: { 
    paddingHorizontal: 10, 
    paddingVertical: 4, 
    borderRadius: 12, 
  },
  statusTexto: { 
    fontSize: 12, 
    fontWeight: '600', 
  },
  cardBody: { 
    gap: 8, 
    marginBottom: 16,
  },
  linha: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 8,
  },
  linhaTexto: { 
    color: '#333', 
  },
  tipoBadge: {
    backgroundColor: '#F3E8FF',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  tipoBadgeTexto: { 
    fontSize: 12, 
    color: '#6B21A8', 
  },
  cardFooter: { 
    flexDirection: 'row', 
    flexWrap: 'wrap',
    gap: 8,
  },
  footerBotao: {
    flexGrow: 1,
    flexBasis: '45%', 
    borderWidth: 1,
    borderColor: '#a755f7',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  footerBotaoCheio: {
    flexBasis: '100%',
  },
  footerBotaoPrimario: {
    backgroundColor: '#a755f7',
  },
  footerBotaoTextoPrimario: {
    color: '#fff',
  },
  footerBotaoTexto: { color: '#a755f7', fontSize: 12, fontWeight: '600' },
});