import { Match, onCleanup, onMount, Show, Switch, Suspense, lazy, createSignal, createEffect, type ParentProps } from 'solid-js';
import { QueryClientProvider, QueryClient, createQuery } from '@tanstack/solid-query';
import { Route, useLocation, useNavigate } from '@solidjs/router';
import { Column, Row, useFocusManager } from '@solidtv/solid/primitives';
import { HashRouter } from '@solidtv/solid/primitives/router';
import { AppContext, createApp, useApp } from './context';
import type { Platform, HostInfo } from '../platform/platform';
import type { Repository } from '../domain/repository';
import { Button, Glass, Menu, palette, motion } from '../ui/components';
import { activeScope, announce, restoreFocus } from '../ui/focus';
import { Backdrop } from '../ui/artwork';
import { MaskedViewport } from '../ui/MaskedViewport';
import { Overlay } from '../ui/Overlay';
import { InputDialog } from '../ui/Input';
import { Profiles } from '../features/profiles/Profiles';
import { DiscoveryPage } from '../features/catalog/Discovery';
import { Catalog } from '../features/catalog/Catalog';
import { createPlayback } from '../features/playback/playback';
import { Config } from '@solidtv/solid';
import { setReducedMotion, setReducedTransparency } from '../ui/theme';
const DetailPage = lazy(() => import('../features/catalog/Detail').then(module => ({ default: module.DetailPage })));
const Settings = lazy(() => import('../features/settings/Settings').then(module => ({ default: module.Settings })));
const Pairing = lazy(() => import('../features/account/Pairing').then(module => ({ default: module.Pairing })));
const PlayerPage = lazy(() => import('../features/playback/Player').then(module => ({ default: module.PlayerPage })));

export function AppRoot(props: { platform: Platform; host: HostInfo; repo: Repository; queries: QueryClient }) {
  const app = createApp(props.platform, props.host, props.repo, props.queries);
  return <AppContext.Provider value={app}><QueryClientProvider client={app.queries}>
    <HashRouter root={Shell}><Route path="/*all" component={Page} /></HashRouter>
  </QueryClientProvider></AppContext.Provider>;
}
function Shell(props: ParentProps) {
  const app = useApp(), navigate = useNavigate(), location = useLocation();
  const [exit, setExit] = createSignal(false), [profileMenu, setProfileMenu] = createSignal(false);
  let playerBackAt = 0, remoteSeekKey: string | undefined, remoteSeekStartedAt = 0;
  app.navigate = path => navigate(path);
  const playback = createPlayback(app.platform, app.repo, app.flixtor, app.anime, app.segments, app.profileId,
    destination => destination ? navigate(destination) : navigate(-1), account => {
      void app.queries.cancelQueries({ queryKey: ['account'] }); app.queries.setQueryData(['account', app.authRevision()], account);
    });
  app.playback = playback;
  app.resumePending = async () => { const pending = app.pendingPlayback; if (!pending) return; app.pendingPlayback = undefined; navigate('/player', { replace: true }); await playback.start(pending.detail, pending.episode, pending.version); };
  useFocusManager({ Back: null, Last: null });
  const account = createQuery(() => ({ queryKey: ['account', app.authRevision()], enabled: !!app.profileId(), queryFn: ({ signal }) => app.flixtor.account(signal), retry: false, staleTime: 60_000 }));
  const isPlayer = () => location.pathname === '/player', profiles = () => !app.profileId() || location.pathname === '/';
  const navVisible = () => !profiles() && !isPlayer() && location.pathname !== '/detail' && location.pathname !== '/pair';
  createEffect(() => {
    const settings = app.data.skip;
    const reduced = settings['display:motion'] === 'reduced' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    Config.animationsEnabled = !reduced; setReducedMotion(reduced); setReducedTransparency(settings['display:transparency'] === 'reduced');
  });
  function back() {
    if ([...app.backHandlers.values()].reverse().some(handler => handler())) { playerBackAt = 0; return; }
    if (isPlayer()) {
      if (playback.state.bufferAhead) { playerBackAt = 0; void playback.buffer(false); return; }
      if (playback.state.stillWatching !== undefined || playback.state.chooser) { playerBackAt = 0; void playback.stop(); return; }
      if (playback.state.preview !== undefined) { playerBackAt = 0; playback.preview(); return; }
      if (playback.state.menu) {
        playerBackAt = 0;
        const menu = playback.state.menu;
        playback.menu(['settings', 'episodes'].includes(menu) ? '' : ['subtitle-size', 'subtitle-appearance', 'subtitle-sync', 'subtitle-tracks'].includes(menu) ? 'subtitle-settings' : 'settings');
        return;
      }
      if (playback.state.countdown !== undefined) { playerBackAt = 0; playback.cancelNext(); return; }
      const now = performance.now();
      if (playerBackAt && now - playerBackAt <= 2000) { playerBackAt = 0; void playback.stop(); return; }
      playerBackAt = now;
      if (playback.state.controls) playback.hideControls(); else playback.interact();
      return;
    }
    playerBackAt = 0;
    if (location.pathname === '/home' || profiles()) setExit(true); else navigate(-1);
  }
  const media = (code: number) => {
    if (!isPlayer() || activeScope() !== 'screen' || document.querySelector('dialog[open]')) return;
    playerBackAt = 0;
    playback.interact();
    if (code === 23 || code === 66 || code === 85) void playback.toggle();
    if (code === 126) void playback.command('play');
    if (code === 127) void playback.command('pause');
    if (code === 87) void playback.nextEpisode();
    if ([88, 89, 90].includes(code)) void playback.command('seek', { position: Math.max(0, Math.min(playback.state.event?.duration || 0, (playback.state.event?.position || 0) + (code === 90 ? 10_000 : -10_000))) });
  };
  const unsubscribe = app.platform.onEvent(event => { if (event.type === 'key') { const code = (event.value as { code: number }).code; if (code === 4) back(); else media(code); } });
  const pointer = () => { if (isPlayer()) playerBackAt = 0; };
  let touchStart: { x: number; y: number; pointerId: number } | undefined;
  let suppressTouchClickUntil = 0;
  const touchDown = (event: PointerEvent) => {
    if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
    touchStart = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
  };
  const touchUp = (event: PointerEvent) => {
    if (!touchStart || touchStart.pointerId !== event.pointerId) return;
    const dx = event.clientX - touchStart.x, dy = event.clientY - touchStart.y;
    touchStart = undefined;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 48) return;
    suppressTouchClickUntil = performance.now() + 350;
    const key = Math.abs(dx) > Math.abs(dy) ? dx < 0 ? 'ArrowRight' : 'ArrowLeft' : dy < 0 ? 'ArrowDown' : 'ArrowUp';
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  };
  const suppressTouchClick = (event: MouseEvent) => {
    if (performance.now() < suppressTouchClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  const touchCancel = () => { touchStart = undefined };
  let wheelAt = 0;
  const mouseMove = (event: PointerEvent) => {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    const target = document.elementsFromPoint(event.clientX, event.clientY)
      .find((element): element is HTMLButtonElement => element instanceof HTMLButtonElement && !element.disabled && !element.hidden);
    if (target && document.activeElement !== target) target.focus({ preventScroll: true });
  };
  const mouseWheel = (event: WheelEvent) => {
    if (document.querySelector('dialog[open]') || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    const now = performance.now();
    if (now - wheelAt < 110) { event.preventDefault(); return; }
    const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
    const amount = horizontal ? event.deltaX : event.deltaY;
    if (!amount) return;
    wheelAt = now;
    event.preventDefault();
    const key = horizontal
      ? amount > 0 ? 'ArrowRight' : 'ArrowLeft'
      : amount > 0 ? 'ArrowDown' : 'ArrowUp';
    (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  };
  window.addEventListener('pointerdown', touchDown, true);
  window.addEventListener('pointerup', touchUp, true);
  window.addEventListener('pointercancel', touchCancel, true);
  window.addEventListener('click', suppressTouchClick, true);
  window.addEventListener('pointermove', mouseMove, true);
  window.addEventListener('wheel', mouseWheel, { capture: true, passive: false });
  const keydown = (event: KeyboardEvent) => {
    if (document.querySelector('dialog[open]') || event.isComposing) return;
    const editable = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
    if (event.repeat && ['Enter', ' ', 'Escape', 'BrowserBack'].includes(event.key)) {
      if (editable && event.key === ' ') return;
      if (event.key === 'Enter' && isPlayer() && !playback.state.menu && playback.state.controls) {
        const direction = Number((document.activeElement as HTMLElement | null)?.dataset.seekRepeat);
        if (direction === -1 || direction === 1) {
          event.preventDefault(); event.stopImmediatePropagation(); playerBackAt = 0;
          void playback.seekBy(direction * 60_000);
          return;
        }
      }
      event.preventDefault(); event.stopImmediatePropagation(); return;
    }
    if (event.key === 'Escape' || event.key === 'BrowserBack') { event.preventDefault(); event.stopImmediatePropagation(); back(); return; }
    if (isPlayer()) playerBackAt = 0;
    if (event.key === 'Tab') {
      const controls = [...document.querySelectorAll<HTMLElement>(`[data-scope="${activeScope()}"]`)].filter(el => !el.hidden && !(el as HTMLButtonElement).disabled && el.tabIndex >= 0);
      if (controls.length) { const index = controls.indexOf(document.activeElement as HTMLElement); const next = (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length; event.preventDefault(); event.stopImmediatePropagation(); controls[next].focus(); }
      return;
    }
    if (editable) return;
    if (event.key === 'Enter') {
      if (isPlayer() && !playback.state.menu && activeScope() === 'screen') {
        event.preventDefault(); event.stopImmediatePropagation();
        void playback.toggle();
      } else event.preventDefault();
    }
    if (event.key === '/' && activeScope() === 'screen' && !isPlayer() && !profiles()) { event.preventDefault(); event.stopImmediatePropagation(); navigate('/search'); }
    if (isPlayer()) {
      if (!playback.state.controls && !playback.state.menu && activeScope() === 'screen' && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault(); event.stopImmediatePropagation();
        if (!event.repeat || remoteSeekKey !== event.key) {
          remoteSeekKey = event.key; remoteSeekStartedAt = performance.now();
        }
        const interval = performance.now() - remoteSeekStartedAt > 3000 ? 60_000 : 10_000;
        const delta = event.key === 'ArrowRight' ? interval : -interval;
        void playback.seekHidden(delta);
        return;
      }
      playback.interact();
      if (event.key === ' ' || event.key === 'MediaPlayPause') { event.preventDefault(); event.stopImmediatePropagation(); media(85); }
    }
  };
  const keyup = (event: KeyboardEvent) => { if (event.key === remoteSeekKey) remoteSeekKey = undefined; };
  window.addEventListener('pointerdown', pointer, true);
  window.addEventListener('keydown', keydown, true);
  window.addEventListener('keyup', keyup, true);
  onCleanup(() => {
    unsubscribe();
    window.removeEventListener('pointerdown', pointer, true);
    window.removeEventListener('pointerdown', touchDown, true);
    window.removeEventListener('pointerup', touchUp, true);
    window.removeEventListener('pointercancel', touchCancel, true);
    window.removeEventListener('click', suppressTouchClick, true);
    window.removeEventListener('pointermove', mouseMove, true);
    window.removeEventListener('wheel', mouseWheel, true);
    window.removeEventListener('keydown', keydown, true);
    window.removeEventListener('keyup', keyup, true);
    playback.dispose();
  });
  onMount(() => { if (app.host.platform === 'android') void app.updates.check(); });
  createEffect(() => { if (app.notice()) announce(app.notice()); });
  const scale = () => Math.min((1920 * (1 - 2 * app.data.fit.horizontal / 100)) / 1728, (1080 * (1 - 2 * app.data.fit.vertical / 100)) / 972);
  const nav = [['home', 'Home', 165, 'home'], ['movies', 'Movies', 170, 'film'], ['shows', 'TV shows', 220, 'tv'], ['anime', 'Anime', 165, 'anime'], ['list', 'My List', 180, 'list'], ['search', 'Search', 180, 'search']] as const;
  return <view width={1920} height={1080}>
    <Show when={!isPlayer()}><Backdrop url={profiles() ? undefined : app.stage()?.backdrop || app.stage()?.poster} /></Show>
    <Show when={!profiles()} fallback={<Profiles />}>
      <Show when={!isPlayer()} fallback={props.children}>
        <Column x={1920 * app.data.fit.horizontal / 100} y={1080 * app.data.fit.vertical / 100} width={1728} height={972} scale={scale()} pivot={0} gap={30} scroll="none">
          <Show when={navVisible()}><Row width={1728} height={94} gap={30} scroll="none">
            <view skipFocus x={0} y={8} width={190} height={51} src="./flixtor-logo.png" imageType="regular" />
            <view width={1132} height={86}><Glass width={1132} height={86} radius={43} hideShadow />
              <Show when={nav.some(([path]) => location.pathname === '/' + path)}><view skipFocus x={16 + nav.slice(0, Math.max(0, nav.findIndex(([path]) => location.pathname === '/' + path))).reduce((sum, entry) => sum + entry[2] + 4, 0)} y={9} width={nav.find(([path]) => location.pathname === '/' + path)?.[2] || 145} height={68} color={0x71859b66} borderRadius={34} transition={{ x: motion.slide, width: motion.slide }} /></Show>
              <Row x={16} y={9} width={1100} height={68} gap={4}>
              {nav.map(([path, label, width, icon], index) => <Button id={`nav-${path}`} label={label} width={width} fontSize={24} icon={icon} quiet selected={location.pathname === '/' + path} selectionFill={false}
                onLeft={() => index > 0 ? restoreFocus(`nav-${nav[index - 1][0]}`) : true}
                onRight={() => index + 1 < nav.length ? restoreFocus(`nav-${nav[index + 1][0]}`) : restoreFocus('profile-menu')}
                action={() => navigate('/' + path)} />)}
            </Row></view>
            <Button label={app.profile()?.name || 'Profiles'} width={68} icon="person" iconOnly id="profile-menu"
              onLeft={() => restoreFocus('nav-search')} onRight={() => restoreFocus('settings-menu')} action={() => setProfileMenu(true)} />
            <Button label="Settings" icon="settings" iconOnly width={68} id="settings-menu"
              onLeft={() => restoreFocus('profile-menu')} onRight={() => true} action={() => navigate('/settings')} />
          </Row></Show>
          <MaskedViewport width={1728} height={navVisible() ? 848 : 972} vertical
            onUp={() => navVisible() && restoreFocus(`nav-${nav.some(([path]) => location.pathname === '/' + path) ? location.pathname.slice(1) : 'home'}`)}>{props.children}</MaskedViewport>
        </Column>
      </Show>
    </Show>
    <Show when={app.notice()}><view x={460} y={930} width={1000} height={90} zIndex={1000}><Glass width={1000} height={90} solid /><text skipFocus x={30} y={23} width={940} height={60} maxLines={2} fontSize={26}>{app.notice()}</text></view></Show>
    <Show when={profileMenu()}><Overlay title={app.profile()?.name || 'Profile'} close={() => setProfileMenu(false)} width={780} height={660}>
      <Menu width={700} height={588} title={app.profile()?.name || 'Profile'} options={[
        { id: 'continue', label: 'Continue Watching', action: () => { setProfileMenu(false); navigate('/continue'); } },
        { id: 'settings', label: 'Settings', action: () => { setProfileMenu(false); navigate('/settings'); } },
        { id: 'switch', label: 'Switch profile', action: () => { setProfileMenu(false); app.lastProfile = app.profileId(); app.setProfileId(''); navigate('/'); } },
        { id: 'status', label: account.isPending ? 'Checking account…' : account.isError ? 'Account unavailable' : account.data === 'VIP' ? 'VIP active' : account.data === 'SIGNED_IN' ? 'Signed in · VIP unverified' : account.data === 'EXPIRED' ? 'Membership expired' : 'Guest', action: () => { setProfileMenu(false); navigate('/settings/account'); } },
        { id: 'close', label: 'Close', action: () => setProfileMenu(false) },
      ]} />
    </Overlay></Show>
    <Show when={exit()}><Overlay title="Exit FlixTor TV?" close={() => setExit(false)} width={860} height={450}>
      <Column width={780} height={378} gap={28} scroll="none"><text skipFocus width={780} height={64} fontSize={42} fontFamily="Roboto700">Exit FlixTor TV?</text>
        <text skipFocus width={780} height={65} fontSize={28} color={palette.muted}>Your place in every story is saved.</text>
        <Row width={780} height={68} gap={20}><Button label="Stay" autofocus primary action={() => setExit(false)} /><Button label="Exit app" action={() => void app.platform.call('exit')} /></Row>
      </Column>
    </Overlay></Show>
    <Show when={app.inputRequest()} keyed>{request => <InputDialog request={request} />}</Show>
  </view>;
}
function Page() {
  const location = useLocation();
  const lazyRoute = () => location.pathname === '/discover' || location.pathname === '/detail' || location.pathname.startsWith('/settings') || location.pathname === '/pair' || location.pathname === '/player';
  // Catalogue queries render their own pending states. Suspending a mounted
  // canvas subtree removes native nodes that Solid later tries to reuse.
  return <Show when={lazyRoute()} fallback={<Catalog />}><Show when={location.pathname} keyed>{_path => <Suspense fallback={<text skipFocus width={1400} height={80} fontSize={30} color={palette.muted}>Loading…</text>}><Switch>
    <Match when={location.pathname === '/discover'}><DiscoveryPage /></Match>
    <Match when={location.pathname === '/detail'}><DetailPage /></Match>
    <Match when={location.pathname.startsWith('/settings')}><Settings /></Match>
    <Match when={location.pathname === '/pair'}><Pairing /></Match>
    <Match when={location.pathname === '/player'}><PlayerPage /></Match>
  </Switch></Suspense>}</Show></Show>;
}
