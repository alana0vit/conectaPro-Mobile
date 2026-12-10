import React, {
  ComponentRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Client, IMessage } from '@stomp/stompjs';
import axios, { AxiosError } from 'axios';
import Toast from 'react-native-toast-message';
import api from '../services/api';
import { getToken } from '../services/auth';
import {
  construirUrlWebSocket,
  DemandChatMessage,
  DemandaChatResumo,
  DemandErrorFrame,
  formatarDiaMensagem,
  formatarHoraMensagem,
} from '../chat/demandChatTypes';

const LIMITE_MENSAGEM = 1000;

interface DemandChatModalProps {
  visivel: boolean;
  demanda: DemandaChatResumo | null;
  usuarioId: number | null | undefined;
  nomeOutraParte: string;
  onClose: () => void;
  onLidas?: (demandId: number) => void;
}

interface MensagemRenderizada extends DemandChatMessage {
  minha: boolean;
  diaLabel: string;
  mostrarDia: boolean;
  horaLabel: string;
}

export function DemandChatModal({
  visivel,
  demanda,
  usuarioId,
  nomeOutraParte,
  onClose,
  onLidas,
}: DemandChatModalProps) {
  const insets = useSafeAreaInsets();
  const demandId = demanda?.id ?? null;

  const [mensagens, setMensagens] = useState<DemandChatMessage[]>([]);
  const [texto, setTexto] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [conectado, setConectado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [bloqueio, setBloqueio] = useState<string | null>(null);

  const clienteRef = useRef<Client | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const onLidasRef = useRef(onLidas);

  useEffect(() => {
    onLidasRef.current = onLidas;
  }, [onLidas]);

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() =>
      scrollRef.current?.scrollToEnd({ animated: true })
    );
  }, []);

  const acrescentarMensagem = useCallback((nova: DemandChatMessage) => {
    setMensagens((atuais) =>
      atuais.some((m) => m.id === nova.id) ? atuais : [...atuais, nova]
    );
  }, []);

  // 1. Histórico inicial e marcação de leitura
  useEffect(() => {
    if (!visivel || !demandId) return undefined;

    const controller = new AbortController();
    let ativo = true;

    const carregarHistorico = async () => {
      try {
        setCarregando(true);
        setBloqueio(null);

        const res = await api.get<DemandChatMessage[]>(
          `/api/demand/${demandId}/messages`,
          { signal: controller.signal }
        );
        if (!ativo) return;

        setMensagens(Array.isArray(res.data) ? res.data : []);

        await api.post(`/api/demand/${demandId}/messages/read`, undefined, {
          signal: controller.signal,
        });
        if (!ativo) return;
        onLidasRef.current?.(demandId);
      } catch (error: unknown) {
        if (!ativo || axios.isCancel(error)) return;
        const axiosErr = error as AxiosError<{ message?: string }>;
        const status = axiosErr.response?.status;
        const msgBackend = axiosErr.response?.data?.message;

        setBloqueio(
          msgBackend ||
          (status === 403
            ? 'Você não participa desta conversa.'
            : 'Não foi possível abrir a conversa agora.')
        );
      } finally {
        if (ativo) setCarregando(false);
      }
    };

    void carregarHistorico();

    return () => {
      ativo = false;
      controller.abort();
    };
  }, [visivel, demandId]);

  // 2. Conexão STOMP em tempo real
  useEffect(() => {
    if (!visivel || !demandId) return undefined;

    let ativo = true;
    let cliente: Client | null = null;

    const iniciarStomp = async () => {
      const token = await getToken();
      if (!ativo || !token) return;

      cliente = new Client({
        webSocketFactory: () =>
          new (WebSocket as any)(construirUrlWebSocket(), undefined, {
            headers: {
              Authorization: `Bearer ${token}`,
              'ngrok-skip-browser-warning': 'true',
            },
          }),
        connectHeaders: { Authorization: `Bearer ${token}` },
        forceBinaryWSFrames: true,
        appendMissingNULLonIncoming: true,
        reconnectDelay: 5000,
        heartbeatIncoming: 15000,
        heartbeatOutgoing: 15000,
        onConnect: () => {
          if (!ativo) return;
          setConectado(true);

          cliente?.subscribe(`/topic/demand.${demandId}`, (frame: IMessage) => {
            try {
              const recebida = JSON.parse(frame.body) as DemandChatMessage;
              acrescentarMensagem(recebida);
              if (Number(recebida.senderId) !== Number(usuarioId)) {
                void api
                  .post(`/api/demand/${demandId}/messages/read`)
                  .catch(() => { });
                onLidasRef.current?.(demandId);
              }
            } catch {
              // Ignora frames malformados
            }
          });

          cliente?.subscribe('/user/queue/errors', (frame: IMessage) => {
            try {
              const corpo = JSON.parse(frame.body) as DemandErrorFrame;
              Toast.show({
                type: 'error',
                text1: corpo?.message || 'Não foi possível enviar a mensagem.',
              });
            } catch {
              Toast.show({
                type: 'error',
                text1: 'Não foi possível enviar a mensagem.',
              });
            }
            setEnviando(false);
          });
        },
        onDisconnect: () => {
          if (ativo) setConectado(false);
        },
        onWebSocketClose: () => {
          if (ativo) setConectado(false);
        },
        onStompError: () => {
          if (ativo) setConectado(false);
        },
      });

      cliente.activate();
      clienteRef.current = cliente;
    };

    void iniciarStomp();

    return () => {
      ativo = false;
      setConectado(false);
      clienteRef.current = null;
      if (cliente) {
        void cliente.deactivate();
      }
    };
  }, [visivel, demandId, usuarioId, acrescentarMensagem]);

  const submeter = async () => {
    const conteudo = texto.trim();
    if (!conteudo || enviando || bloqueio || !demandId) return;

    const payload = conteudo.slice(0, LIMITE_MENSAGEM);
    setEnviando(true);

    if (clienteRef.current?.connected) {
      try {
        clienteRef.current.publish({
          destination: `/app/demand/${demandId}/send`,
          body: JSON.stringify({ content: payload }),
        });
        setTexto('');
        setEnviando(false);
        return;
      } catch {
        // Fallback para POST REST abaixo
      }
    }

    try {
      const res = await api.post<DemandChatMessage>(
        `/api/demand/${demandId}/messages`,
        { content: payload }
      );
      acrescentarMensagem(res.data);
      setTexto('');
    } catch (error: unknown) {
      const axiosErr = error as AxiosError<{ message?: string }>;
      Toast.show({
        type: 'error',
        text1:
          axiosErr.response?.data?.message ||
          'Não foi possível enviar a mensagem.',
      });
    } finally {
      setEnviando(false);
    }
  };

  const mensagensRenderizadas = useMemo<MensagemRenderizada[]>(() => {
    let diaAnterior = '';
    return mensagens.map((m) => {
      const diaLabel = formatarDiaMensagem(m.sentAt);
      const mostrarDia = Boolean(diaLabel && diaLabel !== diaAnterior);
      if (diaLabel) diaAnterior = diaLabel;

      return {
        ...m,
        minha: Number(m.senderId) === Number(usuarioId),
        diaLabel,
        mostrarDia,
        horaLabel: formatarHoraMensagem(m.sentAt),
      };
    });
  }, [mensagens, usuarioId]);

  return (
    <Modal
      visible={visivel && Boolean(demandId)}
      animationType="fade"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.modalRoot}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.kav, { paddingBottom: Math.max(insets.bottom, 10) }]}
        >
          <View style={styles.panel}>
            {/* Header */}
            <View style={styles.header}>
              <View style={styles.headerInfo}>
                <View style={styles.avatar}>
                  <Ionicons name="chatbubble-ellipses" size={16} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.headerTitle} numberOfLines={1}>
                    {nomeOutraParte || 'Conversa'}
                  </Text>
                  {demanda?.title ? (
                    <Text style={styles.headerSubtitle} numberOfLines={1}>
                      {demanda.title}
                    </Text>
                  ) : null}
                </View>
              </View>

              <View style={styles.headerActions}>
                <View style={styles.statusBadge}>
                  <View
                    style={[
                      styles.statusDot,
                      conectado ? styles.dotOnline : styles.dotOffline,
                    ]}
                  />
                  <Text style={styles.statusText}>
                    {conectado ? 'Online' : 'Reconectando'}
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={onClose}
                  style={styles.headerBtn}
                  accessibilityLabel="Fechar conversa"
                >
                  <Ionicons name="close" size={20} color="#fff" />
                </TouchableOpacity>
              </View>
            </View>

            {/* Mensagens */}
            <ScrollView
              ref={scrollRef}
              style={styles.messages}
              contentContainerStyle={styles.messagesContent}
              keyboardShouldPersistTaps="handled"
              onContentSizeChange={scrollToEnd}
            >
              {carregando ? (
                <View style={styles.centerState}>
                  <ActivityIndicator size="large" color="#0066ff" />
                  <Text style={styles.stateText}>Carregando conversa...</Text>
                </View>
              ) : bloqueio ? (
                <View style={styles.centerState}>
                  <Ionicons
                    name="lock-closed-outline"
                    size={34}
                    color="#991b1b"
                  />
                  <Text style={styles.lockText}>{bloqueio}</Text>
                </View>
              ) : mensagensRenderizadas.length === 0 ? (
                <View style={styles.centerState}>
                  <Ionicons
                    name="chatbubbles-outline"
                    size={34}
                    color="#94a3b8"
                  />
                  <Text style={styles.stateText}>
                    Nenhuma mensagem ainda. Combine os detalhes do serviço por
                    aqui.
                  </Text>
                </View>
              ) : (
                mensagensRenderizadas.map((m) => (
                  <View key={m.id}>
                    {m.mostrarDia ? (
                      <View style={styles.daySeparator}>
                        <Text style={styles.daySeparatorText}>
                          {m.diaLabel}
                        </Text>
                      </View>
                    ) : null}

                    <View
                      style={[
                        styles.bubble,
                        m.minha ? styles.bubbleUser : styles.bubbleOther,
                      ]}
                    >
                      {!m.minha ? (
                        <Text style={styles.senderName}>{m.senderName}</Text>
                      ) : null}
                      <Text
                        style={[styles.text, m.minha && styles.textUser]}
                      >
                        {m.content}
                      </Text>
                      <View style={styles.bubbleFooter}>
                        <Text
                          style={[styles.timeText, m.minha && styles.timeUser]}
                        >
                          {m.horaLabel}
                        </Text>
                        {m.minha && m.readAt ? (
                          <Ionicons
                            name="checkmark-done"
                            size={13}
                            color="#dbeafe"
                          />
                        ) : null}
                      </View>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>

            {/* Input */}
            {!bloqueio ? (
              <>
                <View style={styles.inputRow}>
                  <TextInput
                    style={styles.input}
                    value={texto}
                    onChangeText={setTexto}
                    placeholder="Escreva sua mensagem..."
                    placeholderTextColor="#94a3b8"
                    maxLength={LIMITE_MENSAGEM}
                    editable={!carregando && !enviando}
                    multiline
                  />
                  <TouchableOpacity
                    style={[
                      styles.sendBtn,
                      (enviando || carregando || !texto.trim()) &&
                      styles.sendBtnDisabled,
                    ]}
                    disabled={enviando || carregando || !texto.trim()}
                    onPress={() => {
                      void submeter();
                    }}
                    accessibilityLabel="Enviar mensagem"
                  >
                    {enviando ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Ionicons name="send" size={16} color="#fff" />
                    )}
                  </TouchableOpacity>
                </View>

                <Text style={styles.footerNote}>
                  Combine tudo por aqui: conversas fora da plataforma não têm
                  suporte do ConectaPro.
                </Text>
              </>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.25)',
  },
  kav: { flex: 1, justifyContent: 'flex-end' },
  panel: {
    height: '90%',
    marginHorizontal: 10,
    marginBottom: 10,
    borderRadius: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    backgroundColor: '#0066ff',
    gap: 10,
  },
  headerInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#fff', fontSize: 14, fontWeight: '700' },
  headerSubtitle: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 11,
    marginTop: 2,
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  dotOnline: { backgroundColor: '#4ade80' },
  dotOffline: { backgroundColor: '#fbbf24' },
  statusText: { color: '#fff', fontSize: 10.5, fontWeight: '600' },
  headerBtn: { padding: 6, borderRadius: 6 },

  messages: { flex: 1, backgroundColor: '#f8fafc' },
  messagesContent: { padding: 16, flexGrow: 1 },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 10,
  },
  stateText: {
    fontSize: 13.5,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 20,
  },
  lockText: {
    fontSize: 13.5,
    color: '#991b1b',
    textAlign: 'center',
    lineHeight: 20,
  },

  daySeparator: {
    alignSelf: 'center',
    marginVertical: 8,
    paddingVertical: 4,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: '#e2e8f0',
  },
  daySeparatorText: { fontSize: 11, fontWeight: '600', color: '#64748b' },

  bubble: {
    maxWidth: '86%',
    paddingVertical: 10,
    paddingHorizontal: 13,
    borderRadius: 14,
    marginBottom: 10,
  },
  bubbleOther: {
    alignSelf: 'flex-start',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderBottomLeftRadius: 4,
  },
  bubbleUser: {
    alignSelf: 'flex-end',
    backgroundColor: '#0066ff',
    borderBottomRightRadius: 4,
  },
  senderName: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0066ff',
    marginBottom: 2,
  },
  text: { fontSize: 13.5, lineHeight: 20, color: '#1e293b' },
  textUser: { color: '#fff' },
  bubbleFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    marginTop: 4,
  },
  timeText: { fontSize: 10.5, color: '#94a3b8' },
  timeUser: { color: 'rgba(255,255,255,0.8)' },

  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    backgroundColor: '#fff',
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    maxHeight: 110,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    fontSize: 13.5,
    color: '#1e293b',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#0066ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { backgroundColor: '#cbd5e1' },
  footerNote: {
    textAlign: 'center',
    paddingHorizontal: 12,
    paddingBottom: 10,
    fontSize: 10.5,
    color: '#94a3b8',
    backgroundColor: '#fff',
  },
});
