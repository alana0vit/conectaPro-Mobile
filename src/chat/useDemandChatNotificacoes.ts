import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { Client, IMessage } from '@stomp/stompjs';
import { getToken } from '../services/auth';
import {
  construirUrlWebSocket,
  DemandaChatResumo,
  DemandNotificationFrame,
} from './demandChatTypes';

export function useDemandChatNotificacoes(
  usuarioId: number | null | undefined,
  chatAbertoDemandId?: number | null
) {
  const [naoLidas, setNaoLidas] = useState<Record<number, number>>({});
  const chatAbertoRef = useRef<number | null>(chatAbertoDemandId ?? null);

  useEffect(() => {
    chatAbertoRef.current = chatAbertoDemandId ?? null;
  }, [chatAbertoDemandId]);

  const marcarLidas = useCallback((demandId: number) => {
    setNaoLidas((prev) => {
      if (!prev[demandId]) return prev;
      const atualizado = { ...prev };
      delete atualizado[demandId];
      return atualizado;
    });
  }, []);

  const sincronizarComDemandas = useCallback((demandas: DemandaChatResumo[]) => {
    setNaoLidas((prev) => {
      const proximo = { ...prev };
      for (const d of demandas) {
        if (typeof d.unreadMessagesCount === 'number') {
          if (
            d.unreadMessagesCount > 0 &&
            Number(d.id) !== Number(chatAbertoRef.current)
          ) {
            proximo[d.id] = d.unreadMessagesCount;
          } else {
            delete proximo[d.id];
          }
        }
      }
      return proximo;
    });
  }, []);

  useEffect(() => {
    if (!usuarioId) return undefined;

    let ativo = true;
    let cliente: Client | null = null;

    const conectar = async () => {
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
          cliente?.subscribe('/user/queue/notifications', (frame: IMessage) => {
            try {
              const payload = JSON.parse(frame.body) as DemandNotificationFrame;
              const idDemanda = Number(payload.demandId ?? payload.demandaId);
              if (!Number.isFinite(idDemanda) || idDemanda <= 0) return;

              if (Number(chatAbertoRef.current) === idDemanda) return;

              setNaoLidas((prev) => ({
                ...prev,
                [idDemanda]:
                  typeof payload.unreadCount === 'number'
                    ? payload.unreadCount
                    : (prev[idDemanda] ?? 0) + 1,
              }));
            } catch {
              // Ignora frames malformados
            }
          });
        },
      });

      cliente.activate();
    };

    void conectar();

    const subAppState = AppState.addEventListener(
      'change',
      (estado: AppStateStatus) => {
        if (estado === 'active' && cliente && !cliente.active) {
          cliente.activate();
        }
      }
    );

    return () => {
      ativo = false;
      subAppState.remove();
      if (cliente) {
        void cliente.deactivate();
      }
    };
  }, [usuarioId]);

  return { naoLidas, marcarLidas, sincronizarComDemandas };
}
