import type { NotificationSettings, PushConfig } from '@ashlar/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { pushSupport, subscribeDevice, syncDevice, unsubscribeDevice } from '../../lib/push.ts';
import { pushConfigQuery, useApiMutation } from '../../lib/queries.ts';
import { Button, ErrorText } from '../ui.tsx';

const TYPES: (keyof NotificationSettings)[] = ['taskReview', 'webhookFailed'];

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
        {t.notifications.enable}
      </label>
      {denied && <p className="text-danger">{t.notifications.denied}</p>}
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
        <legend className="font-medium">{t.notifications.notifyWhen}</legend>
        {TYPES.map((type) => (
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
            {t.notifications.types[type]}
          </label>
        ))}
        <p className="text-xs text-muted">{t.notifications.reviewHint}</p>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={config.subscriptions === 0 || test.isPending}
          onClick={() => test.mutate({ path: '/notifications/test', method: 'POST' })}
        >
          {t.common.sendTest}
        </Button>
        <span className="text-muted">{t.notifications.devices(config.subscriptions)}</span>
        <output className="text-muted">{test.isSuccess && t.notifications.testSent}</output>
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
      <h2 className="text-lg font-medium">{t.notifications.title}</h2>
      {support !== 'ok' && <p className="text-muted">{t.notifications[support]}</p>}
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
