import type { NotificationSettings, PushConfig } from '@ashlar/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '../../lib/api.ts';
import { pushSupport, subscribeDevice, syncDevice, unsubscribeDevice } from '../../lib/push.ts';
import { pushConfigQuery, useApiMutation } from '../../lib/queries.ts';
import { Button, ErrorText } from '../ui.tsx';

const UNAVAILABLE = {
  insecure: 'Las notificaciones necesitan una conexión segura: entra por HTTPS.',
  install:
    'En iPhone y iPad, instala antes la aplicación: Compartir, «Añadir a pantalla de inicio», y ábrela desde el icono.',
  unsupported: 'Este navegador no admite notificaciones.',
};

const TYPES: [keyof NotificationSettings, string][] = [
  ['taskReview', 'Una tarea llega a «Por revisar»'],
  ['webhookFailed', 'Un webhook agota los reintentos'],
];

const checkRow = 'flex min-h-9 cursor-pointer items-center gap-2';
const checkbox = 'size-5 accent-accent';

function Device({ publicKey }: { publicKey: string }) {
  const queryClient = useQueryClient();
  const queryKey = ['push-device', publicKey];
  const device = useQuery({
    queryKey,
    queryFn: async () => {
      const subscribed = await syncDevice(publicKey);
      if (subscribed) void queryClient.invalidateQueries(pushConfigQuery);
      return subscribed;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  const toggle = useMutation({
    mutationFn: async (enable: boolean) => {
      if (!enable) return unsubscribeDevice();
      // Must be asked right from the click.
      if ((await Notification.requestPermission()) === 'granted') await subscribeDevice(publicKey);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries(pushConfigQuery),
      ]),
  });
  const denied = Notification.permission === 'denied';
  const error = toggle.error ?? device.error;

  return (
    <div className="space-y-1">
      <label className={checkRow}>
        <input
          type="checkbox"
          className={checkbox}
          checked={device.data ?? false}
          disabled={denied || device.isPending || toggle.isPending}
          onChange={(event) => toggle.mutate(event.target.checked)}
        />
        Recibir notificaciones en este dispositivo
      </label>
      {denied && (
        <p className="text-danger">
          Has bloqueado las notificaciones. Permítelas en los ajustes del sitio (el icono junto a la
          dirección) y recarga la página.
        </p>
      )}
      <ErrorText>{error && errorMessage(error)}</ErrorText>
    </div>
  );
}

function Preferences({ config }: { config: PushConfig }) {
  const save = useApiMutation([pushConfigQuery.queryKey]);
  const test = useApiMutation([pushConfigQuery.queryKey]);
  const error = save.error ?? test.error;

  return (
    <>
      <fieldset>
        <legend className="font-medium">Avisar cuando</legend>
        {TYPES.map(([type, label]) => (
          <label key={type} className={checkRow}>
            <input
              type="checkbox"
              className={checkbox}
              checked={config.settings[type]}
              disabled={save.isPending}
              onChange={(event) =>
                save.mutate({
                  path: '/notifications/settings',
                  method: 'PUT',
                  body: { ...config.settings, [type]: event.target.checked },
                })
              }
            />
            {label}
          </label>
        ))}
        <p className="text-xs text-muted">
          El aviso de «Por revisar» solo llega cuando la mueve un agente o una aplicación, no cuando
          la mueves tú.
        </p>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={config.subscriptions === 0 || test.isPending}
          onClick={() => test.mutate({ path: '/notifications/test', method: 'POST' })}
        >
          Enviar prueba
        </Button>
        <span className="text-muted">Dispositivos que reciben avisos: {config.subscriptions}</span>
        <output className="text-muted">
          {test.isSuccess && 'Enviada: llegará en unos segundos.'}
        </output>
      </div>
      <ErrorText>{error && errorMessage(error)}</ErrorText>
    </>
  );
}

export function Notifications() {
  const config = useQuery(pushConfigQuery);
  const support = pushSupport();

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">Notificaciones</h2>
      {support !== 'ok' && <p className="text-muted">{UNAVAILABLE[support]}</p>}
      <ErrorText>{config.error && errorMessage(config.error)}</ErrorText>
      {config.data && (
        <>
          {support === 'ok' && <Device publicKey={config.data.publicKey} />}
          <Preferences config={config.data} />
        </>
      )}
    </section>
  );
}
