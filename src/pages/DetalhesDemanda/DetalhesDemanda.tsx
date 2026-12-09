import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Modal,
  Image,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import axios, { AxiosError } from 'axios';
import api from '../../services/api';
import DetalhesSolicitacao from '../DetalhesSolicitacao/DetalhesSolicitacao';

type DetalhesDemandaRouteProp = RouteProp<RootStackParamList, 'DetalhesDemanda'>;

interface DemandaEndereco {
  street?: string;
  number?: string;
  neighborhood?: string;
  city?: string;
}

interface DemandaCategoria {
  id?: number;
  name?: string;
}

interface DemandaUsuarioResumo {
  id?: number;
  name?: string;
  phone?: string;
}

interface DemandaDetalhe {
  id: number;
  title: string;
  description: string;
  demandStatus: string;
  suggestedValue?: number | string | null;
  finalValue?: number | string | null;
  suggestedDate?: string | Date | null;
  imgUrl?: string | string[] | null;
  addressId?: DemandaEndereco | null;
  categoryId?: DemandaCategoria | null;
  professionalId?: DemandaUsuarioResumo | null;
  clientId?: DemandaUsuarioResumo | null;
  [key: string]: unknown;
}

interface PagamentoSimulado {
  id: number;
  amount?: number | string | null;
}

const formatarMoeda = (valor: number | string | null | undefined): string => {
  if (valor == null || valor === '') return 'Não informado';
  const numero = Number(valor);
  if (Number.isNaN(numero)) return 'Não informado';
  return numero.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

const formatarData = (data: string | Date | null | undefined): string => {
  if (!data) return 'Não informada';
  const d = new Date(data);
  if (Number.isNaN(d.getTime())) return 'Não informada';
  return d.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
};

const formatarEndereco = (addressId: DemandaEndereco | null | undefined): string | null => {
  if (!addressId) return null;
  const partes = [
    addressId.street,
    addressId.number,
    addressId.neighborhood,
    addressId.city,
  ].filter(Boolean);
  return partes.length > 0 ? partes.join(', ') : null;
};

const getStatusPill = (status: string) => {
  const s = String(status).toUpperCase();
  if (s === 'ABERTO') return { text: 'Aguardando Resposta', style: styles.pillAberto };
  if (s === 'AGUARDANDO') return { text: 'Em Andamento', style: styles.pillAguardando };
  if (s === 'FECHADO') return { text: 'Concluída', style: styles.pillFechado };
  if (s === 'REJEITADO') return { text: 'Recusada', style: styles.pillRejeitado };
  return { text: s, style: {} };
};

const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
};

export default function DetalhesDemanda() {
  const route = useRoute<DetalhesDemandaRouteProp>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { modo } = route.params;
  const demanda = route.params.demanda as unknown as DemandaDetalhe;

  const [confirmacao, setConfirmacao] = useState({
    visivel: false,
    novoStatus: null as string | null,
    tituloAcao: '',
  });

  const [imagensBase64, setImagensBase64] = useState<string[]>([]);
  const [carregandoImagens, setCarregandoImagens] = useState(false);
  const [imagemAmpliada, setImagemAmpliada] = useState<string | null>(null);
  const [pagamento, setPagamento] = useState<PagamentoSimulado | null>(null);
  const [processando, setProcessando] = useState(false);

  useEffect(() => {
    const raw = demanda?.imgUrl;
    const fotos = Array.isArray(raw)
      ? raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : typeof raw === 'string' && raw.trim().length > 0
        ? [raw]
        : [];

    if (fotos.length === 0) {
      setImagensBase64([]);
      return;
    }

    const controller = new AbortController();

    const carregarImagens = async () => {
      setCarregandoImagens(true);
      try {
        const promessas = fotos.map(async (nomeArquivo) => {
          const url = nomeArquivo.startsWith('http')
            ? nomeArquivo
            : `/api/images/${nomeArquivo}`;
          try {
            const response = await api.get<ArrayBuffer>(url, {
              responseType: 'arraybuffer',
              signal: controller.signal,
            });
            const base64 = arrayBufferToBase64(response.data);
            const mimeType =
              (response.headers['content-type'] as string | undefined) || 'image/jpeg';
            return `data:${mimeType};base64,${base64}`;
          } catch (error) {
            if (!axios.isCancel(error)) {
              console.error('Erro ao baixar imagem:', error);
            }
            return null;
          }
        });

        const resultados = await Promise.all(promessas);
        if (!controller.signal.aborted) {
          setImagensBase64(resultados.filter((uri): uri is string => uri !== null));
        }
      } catch (error) {
        if (!axios.isCancel(error)) {
          console.error('Erro ao carregar imagens:', error);
        }
      } finally {
        if (!controller.signal.aborted) {
          setCarregandoImagens(false);
        }
      }
    };

    void carregarImagens();

    return () => controller.abort();
  }, [demanda?.imgUrl]);

  const processarAtualizacaoStatus = async (novoStatus: string) => {
    try {
      if (novoStatus === 'AGUARDANDO') {
        await api.patch(`/api/demand/${demanda.id}/accept`, {});
      } else {
        await api.patch(`/api/demand/${demanda.id}/status`, { status: novoStatus });
      }
      if (novoStatus === 'AGUARDANDO') {
        Toast.show({
          type: 'success',
          text1: 'Serviço aceito. O cliente foi encaminhado para o pagamento.',
        });
      } else if (novoStatus === 'FECHADO') {
        Toast.show({ type: 'info', text1: 'Serviço finalizado.' });
      } else if (novoStatus === 'REJEITADO') {
        Toast.show({ type: 'error', text1: 'Serviço recusado.' });
      }
      navigation.goBack();
    } catch (error: unknown) {
      const axiosErr = error as AxiosError<{ message?: string }>;
      const msgErro =
        axiosErr.response?.data?.message || 'Falha ao atualizar o status do pedido.';
      Toast.show({ type: 'error', text1: msgErro });
    }
  };

  const responderPagamento = async (acao: 'aprovar' | 'recusar') => {
    if (!pagamento) return;
    try {
      setProcessando(true);
      await api.post(`/api/payments/${pagamento.id}/${acao}`);
      setProcessando(false);
      setPagamento(null);

      if (acao === 'aprovar') {
        Toast.show({
          type: 'success',
          text1: 'Pagamento aprovado! Dados de contato liberados.',
        });
        navigation.goBack();
      } else {
        Toast.show({
          type: 'info',
          text1: 'Pagamento recusado.',
        });
      }
    } catch {
      setProcessando(false);
      Toast.show({
        type: 'error',
        text1: 'Não foi possível concluir o pagamento.',
      });
    }
  };

  const iniciarPagamento = async () => {
    try {
      const res = await api.post<{ payment?: PagamentoSimulado }>(
        `/api/payments/demand/${demanda.id}/checkout`
      );
      const payment = res.data?.payment;
      if (!payment?.id) {
        throw new Error('Checkout não retornado.');
      }
      setPagamento(payment);
    } catch {
      Toast.show({
        type: 'error',
        text1: 'Não foi possível iniciar o pagamento.',
      });
    }
  };

  const solicitarConfirmacao = (novoStatus: string, acaoTexto: string) => {
    setConfirmacao({ visivel: true, novoStatus, tituloAcao: acaoTexto });
  };

  const executarAcaoConfirmada = () => {
    if (confirmacao.novoStatus) {
      void processarAtualizacaoStatus(confirmacao.novoStatus);
    }
    setConfirmacao({ visivel: false, novoStatus: null, tituloAcao: '' });
  };

  const statusInfo = getStatusPill(demanda.demandStatus);
  const isCliente = modo === 'CLIENTE';
  const isProfissional = modo === 'PROFISSIONAL';

  const endereco = formatarEndereco(demanda?.addressId);

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 24, 40) },
        ]}
        showsVerticalScrollIndicator={true}
      >
        <TouchableOpacity style={styles.btnVoltar} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color="#007bff" />
          <Text style={styles.btnVoltarText}>Voltar</Text>
        </TouchableOpacity>

        <Text style={styles.titulo}>{demanda.title}</Text>
        <View style={[styles.pillBase, statusInfo.style]}>
          <Text style={styles.pillText}>{statusInfo.text}</Text>
        </View>

        <View style={styles.infoBadgesContainer}>
          {demanda?.categoryId?.name ? (
            <View style={styles.categoryTag}>
              <Ionicons name="pricetag" size={12} color="#2563eb" />
              <Text style={styles.categoryTagText}>{demanda.categoryId.name}</Text>
            </View>
          ) : null}

          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <Ionicons name="cash-outline" size={14} color="#3b82f6" />
              <Text style={styles.metaText}>{formatarMoeda(demanda?.suggestedValue)}</Text>
            </View>
            <View style={styles.metaItem}>
              <Ionicons name="calendar-outline" size={14} color="#3b82f6" />
              <Text style={styles.metaText}>{formatarData(demanda?.suggestedDate)}</Text>
            </View>
          </View>

          {endereco ? (
            <View style={styles.addressLine}>
              <Ionicons name="location-outline" size={14} color="#3b82f6" />
              <Text style={styles.addressText}>{endereco}</Text>
            </View>
          ) : null}
        </View>

        {isCliente && demanda.professionalId?.name ? (
          <View style={styles.infoRow}>
            <Ionicons name="person-outline" size={14} color="#666" />
            <Text style={styles.infoText}>
              Profissional: {demanda.professionalId.name}
              {demanda.professionalId.phone ? ` • ${demanda.professionalId.phone}` : ''}
            </Text>
          </View>
        ) : null}

        {isProfissional && demanda.clientId?.name ? (
          <View style={styles.infoRow}>
            <Ionicons name="person-outline" size={14} color="#666" />
            <Text style={styles.infoText}>
              Cliente: {demanda.clientId.name}
              {demanda.clientId.phone ? ` • ${demanda.clientId.phone}` : ''}
            </Text>
          </View>
        ) : null}

        <Text style={styles.sectionTitle}>Descrição</Text>
        <Text style={styles.descricao}>{demanda.description}</Text>

        {carregandoImagens ? (
          <ActivityIndicator color="#0066ff" style={{ marginVertical: 15 }} />
        ) : imagensBase64.length > 0 ? (
          <View style={styles.fotoGaleria}>
            <Text style={styles.fotoGaleriaTitulo}>
              <Ionicons name="images-outline" size={14} color="#0066ff" /> Fotos anexadas (
              {imagensBase64.length})
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.fotoScroll}>
              {imagensBase64.map((uri, idx) => (
                <TouchableOpacity key={idx} onPress={() => setImagemAmpliada(uri)}>
                  <Image source={{ uri }} style={styles.fotoImage} resizeMode="cover" />
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {String(demanda.demandStatus).toUpperCase() === 'AGUARDANDO' && (
          <DetalhesSolicitacao demanda={route.params.demanda} modo={modo} />
        )}

        {String(demanda.demandStatus).toUpperCase() === 'AGUARDANDO_PAGAMENTO' && isCliente && (
          <View style={styles.paymentBox}>
            <Text style={styles.paymentTitle}>Pagamento necessário</Text>
            <Text style={styles.paymentText}>
              O profissional aceitou a solicitação e definiu o valor final.
            </Text>
            <Text style={styles.paymentText}>
              Valor: <Text style={styles.paymentValor}>{formatarMoeda(demanda.finalValue)}</Text>
            </Text>
            <TouchableOpacity
              style={styles.btnPagar}
              onPress={() => {
                void iniciarPagamento();
              }}
            >
              <Ionicons name="card-outline" size={18} color="#fff" />
              <Text style={styles.btnText}>Ir para pagamento</Text>
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.actionsContainer}>
          {isCliente && String(demanda.demandStatus).toUpperCase() === 'ABERTO' && (
            <TouchableOpacity
              style={styles.btnPrimary}
              onPress={() => navigation.navigate('EditarDemanda', { id: demanda.id })}
            >
              <Ionicons name="create-outline" size={18} color="#fff" />
              <Text style={styles.btnText}>Editar Esta Solicitação</Text>
            </TouchableOpacity>
          )}
          {isCliente && String(demanda.demandStatus).toUpperCase() === 'REJEITADO' && (
            <TouchableOpacity
              style={styles.btnSuccess}
              onPress={() => navigation.navigate('ListaProf', { reassignDemandId: demanda.id })}
            >
              <Ionicons name="swap-horizontal-outline" size={18} color="#fff" />
              <Text style={styles.btnText}>Solicitar a Outro Profissional</Text>
            </TouchableOpacity>
          )}

          {isProfissional && String(demanda.demandStatus).toUpperCase() === 'ABERTO' && (
            <View style={styles.buttonRow}>
              <TouchableOpacity
                style={[styles.btnAction, styles.btnAccept]}
                onPress={() =>
                  solicitarConfirmacao('AGUARDANDO', 'aceitar esta solicitação de serviço')
                }
              >
                <Ionicons name="checkmark" size={18} color="#fff" />
                <Text style={styles.btnText}>Aceitar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btnAction, styles.btnDecline]}
                onPress={() =>
                  solicitarConfirmacao('REJEITADO', 'recusar esta solicitação de serviço')
                }
              >
                <Ionicons name="close" size={18} color="#fff" />
                <Text style={styles.btnText}>Recusar</Text>
              </TouchableOpacity>
            </View>
          )}
          {isProfissional && String(demanda.demandStatus).toUpperCase() === 'AGUARDANDO' && (
            <TouchableOpacity
              style={[styles.btnAction, styles.btnFinish]}
              onPress={() => solicitarConfirmacao('FECHADO', 'finalizar este serviço de vez')}
            >
              <Ionicons name="checkmark-circle-outline" size={18} color="#fff" />
              <Text style={styles.btnText}>Finalizar Serviço</Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>

      <Modal
        visible={!!imagemAmpliada}
        transparent={false}
        animationType="fade"
        onRequestClose={() => setImagemAmpliada(null)}
      >
        <View style={styles.modalImagemContainer}>
          <TouchableOpacity
            style={[styles.fecharImagemBtn, { top: Math.max(insets.top + 12, 50) }]}
            onPress={() => setImagemAmpliada(null)}
          >
            <Ionicons name="close" size={30} color="#fff" />
          </TouchableOpacity>
          {imagemAmpliada ? (
            <Image
              source={{ uri: imagemAmpliada }}
              style={styles.imagemAmpliada}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </Modal>

      <Modal
        visible={confirmacao.visivel}
        transparent
        animationType="fade"
        onRequestClose={() =>
          setConfirmacao({ visivel: false, novoStatus: null, tituloAcao: '' })
        }
      >
        <View style={styles.modalOverlay}>
          <View style={styles.confirmModal}>
            <Ionicons name="warning" size={40} color="#ffc107" style={{ marginBottom: 10 }} />
            <Text style={styles.confirmTitle}>Confirmar Ação</Text>
            <Text style={styles.confirmText}>
              Você tem certeza de que deseja{' '}
              <Text style={{ fontWeight: '700' }}>{confirmacao.tituloAcao}</Text>? Essa operação
              alterará o andamento do chamado.
            </Text>
            <View style={styles.confirmButtons}>
              <TouchableOpacity
                style={styles.btnCancel}
                onPress={() =>
                  setConfirmacao({ visivel: false, novoStatus: null, tituloAcao: '' })
                }
              >
                <Text style={styles.btnCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.btnConfirm} onPress={executarAcaoConfirmada}>
                <Text style={styles.btnConfirmText}>Sim, Continuar</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={!!pagamento}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!processando) setPagamento(null);
        }}
      >
        <View style={styles.overlay}>
          <View style={styles.box}>
            <Text style={styles.badge}>
              MODO SIMULADO — nenhum dinheiro real será cobrado
            </Text>

            <Text style={styles.title}>Confirmar pagamento</Text>

            <Text style={styles.plano}>Pagamento do serviço</Text>

            <Text style={styles.valor}>
              {formatarMoeda(pagamento?.amount ?? demanda.finalValue)}
            </Text>

            <Text style={styles.pergunta}>Deseja aprovar o pagamento deste serviço?</Text>

            <TouchableOpacity
              style={[styles.botao, styles.aprovar]}
              disabled={processando}
              onPress={() => {
                void responderPagamento('aprovar');
              }}
            >
              <Text style={styles.botaoTexto}>
                {processando ? 'Processando...' : 'Aprovar pagamento'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.botao, styles.recusar]}
              disabled={processando}
              onPress={() => {
                void responderPagamento('recusar');
              }}
            >
              <Text style={styles.botaoTexto}>Recusar pagamento</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  scrollContent: { padding: 20, paddingBottom: 40 },
  btnVoltar: { flexDirection: 'row', alignItems: 'center', marginBottom: 20, gap: 6 },
  btnVoltarText: { fontSize: 16, color: '#007bff', fontWeight: '500' },
  titulo: { fontSize: 22, fontWeight: '700', color: '#1a202c', marginBottom: 10 },
  pillBase: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 50,
    alignSelf: 'flex-start',
    marginBottom: 15,
  },
  pillAberto: { backgroundColor: '#e6f0ff' },
  pillAguardando: { backgroundColor: '#fff9db' },
  pillFechado: { backgroundColor: '#ebfbee' },
  pillRejeitado: { backgroundColor: '#fff5f5' },
  pillText: { fontSize: 11, fontWeight: '600', color: '#333' },

  infoBadgesContainer: { gap: 8, marginBottom: 15 },
  categoryTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#eff6ff',
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: 50,
    alignSelf: 'flex-start',
  },
  categoryTagText: { fontSize: 11, fontWeight: '700', color: '#2563eb', letterSpacing: 0.3 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap' },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: 13, color: '#475569', fontWeight: '500' },
  addressLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  addressText: { fontSize: 13, color: '#475569', fontWeight: '500', flex: 1 },

  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 15 },
  infoText: { fontSize: 14, color: '#4a5568' },

  sectionTitle: { fontSize: 14, fontWeight: '700', color: '#333', marginBottom: 8, marginTop: 5 },
  descricao: {
    fontSize: 14,
    color: '#2d3748',
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 10,
    lineHeight: 22,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 15,
  },

  fotoGaleria: { marginBottom: 15 },
  fotoGaleriaTitulo: { fontSize: 12, fontWeight: '600', color: '#475569', marginBottom: 8 },
  fotoScroll: { marginTop: 4 },
  fotoImage: {
    width: 200,
    height: 150,
    borderRadius: 10,
    marginRight: 10,
    backgroundColor: '#f1f5f9',
  },

  modalImagemContainer: {
    flex: 1,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fecharImagemBtn: {
    position: 'absolute',
    top: 50,
    right: 20,
    zIndex: 10,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 20,
    padding: 8,
  },
  imagemAmpliada: {
    width: '100%',
    height: '80%',
  },

  actionsContainer: { marginTop: 10, gap: 12 },
  btnPrimary: {
    backgroundColor: '#0066ff',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
    borderRadius: 8,
    gap: 8,
  },
  btnSuccess: {
    backgroundColor: '#2b8a3e',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
    borderRadius: 8,
    gap: 8,
  },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  buttonRow: { flexDirection: 'row', gap: 10 },
  btnAction: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
    borderRadius: 8,
    gap: 8,
  },
  btnAccept: { backgroundColor: '#10b981' },
  btnDecline: { backgroundColor: '#ef4444' },
  btnFinish: { backgroundColor: '#3b82f6', marginTop: 8 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(26,32,44,0.4)',
    justifyContent: 'center',
    padding: 20,
  },
  confirmModal: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    marginHorizontal: 20,
  },
  confirmTitle: { fontSize: 18, fontWeight: '700', color: '#1a202c', marginBottom: 10 },
  confirmText: {
    fontSize: 14,
    color: '#4a5568',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  confirmButtons: { flexDirection: 'row', gap: 10, width: '100%' },
  btnCancel: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e0',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  btnCancelText: { fontWeight: '600', color: '#475569' },
  btnConfirm: {
    flex: 1,
    backgroundColor: '#0066ff',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnConfirmText: { fontWeight: '700', color: '#fff' },
  paymentBox: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 12,
    padding: 16,
    marginBottom: 15,
    gap: 6,
  },
  paymentTitle: { fontSize: 17, fontWeight: '700', color: '#92400e' },
  paymentText: { fontSize: 13, color: '#92400e', lineHeight: 19 },
  paymentValor: { fontWeight: '800' },
  btnPagar: {
    backgroundColor: '#0066ff',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
    borderRadius: 8,
    gap: 8,
    marginTop: 8,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  box: {
    width: '100%',
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  badge: {
    backgroundColor: '#fef3c7',
    color: '#92400e',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 6,
    fontSize: 12,
    textAlign: 'center',
  },
  title: { fontSize: 20, fontWeight: 'bold', marginTop: 6 },
  plano: { fontSize: 16, color: '#6b7280' },
  valor: { fontSize: 32, fontWeight: 'bold', marginVertical: 6 },
  pergunta: { fontSize: 14, color: '#6b7280', marginBottom: 6 },
  botao: { width: '100%', paddingVertical: 12, borderRadius: 8, alignItems: 'center' },
  aprovar: { backgroundColor: '#16a34a' },
  recusar: { backgroundColor: '#dc2626' },
  botaoTexto: { color: '#fff', fontWeight: 'bold', fontSize: 16 },
});
