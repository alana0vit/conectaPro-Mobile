import api from '../services/api';

export interface DemandChatMessage {
  id: number;
  demandId?: number;
  senderId: number;
  senderName: string;
  content: string;
  sentAt: string;
  readAt?: string | null;
}

export interface DemandNotificationFrame {
  demandId?: number;
  demandaId?: number;
  type?: string;
  unreadCount?: number;
}

export interface DemandErrorFrame {
  message?: string;
}

export interface DemandPartyRef {
  id?: number;
  name?: string;
  phone?: string;
}

export interface DemandaChatResumo {
  id: number;
  title: string;
  demandStatus: string;
  unreadMessagesCount?: number;
  clientId?: DemandPartyRef | number | null;
  professionalId?: DemandPartyRef | number | null;
  clientName?: string;
  professionalName?: string;
}

const STATUS_CHAT_LIBERADO = new Set(['AGUARDANDO', 'FECHADO']);

export const contatoLiberado = (status: string | null | undefined): boolean => {
  if (!status) return false;
  return STATUS_CHAT_LIBERADO.has(String(status).toUpperCase());
};

export const construirUrlWebSocket = (): string => {
  const base =
    api.defaults.baseURL ||
    process.env.EXPO_PUBLIC_API_BASE_URL ||
    'http://localhost:8080';
  return `${base.replace(/^http/i, 'ws').replace(/\/$/, '')}/ws`;
};

export const formatarHoraMensagem = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '';
  return data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
};

export const formatarDiaMensagem = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '';

  const hoje = new Date();
  const ontem = new Date();
  ontem.setDate(hoje.getDate() - 1);

  const mesmoDia = (a: Date, b: Date): boolean => a.toDateString() === b.toDateString();

  if (mesmoDia(data, hoje)) return 'Hoje';
  if (mesmoDia(data, ontem)) return 'Ontem';
  return data.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

export const obterNomeOutraParte = (
  demanda: DemandaChatResumo | null | undefined,
  papelAtual: 'CLIENT' | 'PROFESSIONAL'
): string => {
  if (!demanda) return 'Conversa';

  if (papelAtual === 'CLIENT') {
    if (demanda.professionalName) return demanda.professionalName;
    if (demanda.professionalId && typeof demanda.professionalId === 'object') {
      return demanda.professionalId.name || 'Profissional';
    }
    return 'Profissional';
  }

  if (demanda.clientName) return demanda.clientName;
  if (demanda.clientId && typeof demanda.clientId === 'object') {
    return demanda.clientId.name || 'Cliente';
  }
  return 'Cliente';
};
