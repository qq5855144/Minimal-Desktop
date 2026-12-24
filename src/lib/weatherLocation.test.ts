import manifest from '../../public/manifest.json';
import { afterEach, describe, expect, it, vi } from 'vitest';

async function setup(values = new Map<string, string>()) {
  vi.resetModules();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ city: '厦门市', latitude: 24.48, longitude: 118.09 }) }));
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  const getCurrentPosition = vi.fn();
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
  const service = await import('./weatherLocation');
  const weather = await import('./weather');
  return { ...service, ...weather, getCurrentPosition, values };
}
afterEach(() => { vi.unstubAllGlobals(); });
describe('automatic weather location', () => {
  it('deduplicates permission requests and stores rounded device coordinates', async () => {
    const service = await setup();
    const first = service.locateWeather();
    const second = service.locateWeather();
    await Promise.resolve();
    expect(service.getCurrentPosition).toHaveBeenCalledTimes(1);
    service.getCurrentPosition.mock.calls[0][0]({ coords: { latitude: 24.47981, longitude: 118.08941 } });
    await Promise.all([first, second]);
    expect(service.readWeatherCity()).toEqual({ name: '厦门市', source: 'device', latitude: 24.48, longitude: 118.09 });
    await service.locateWeather();
    expect(service.getCurrentPosition).toHaveBeenCalledTimes(1);
  });
  it('retains permission error without repeatedly prompting, but allows explicit retry', async () => {
    const service = await setup();
    service.getCurrentPosition.mockImplementation((_success, failure) => failure({ code: 1 }));
    await expect(service.locateWeather()).rejects.toThrow('允许定位');
    await expect(service.locateWeather()).rejects.toThrow('允许定位');
    expect(service.getCurrentPosition).toHaveBeenCalledTimes(1);
    await expect(service.locateWeather(true)).rejects.toThrow('允许定位');
    expect(service.getCurrentPosition).toHaveBeenCalledTimes(2);
  });
  it('reuses the stored device location when the desktop opens again', async () => {
    const first = await setup();
    first.getCurrentPosition.mockImplementation((success) => success({ coords: { latitude: 24.48, longitude: 118.09 } }));
    await first.locateWeather();
    expect(first.getCurrentPosition).toHaveBeenCalledTimes(1);
    const reopened = await setup(first.values);
    await reopened.locateWeather();
    expect(reopened.getCurrentPosition).not.toHaveBeenCalled();
    expect(reopened.readWeatherCity()).toMatchObject({ source: 'device', latitude: 24.48, longitude: 118.09 });
  });
  it('remembers a denied permission across desktop visits until the user retries', async () => {
    const first = await setup();
    first.getCurrentPosition.mockImplementation((_success, failure) => failure({ code: 1 }));
    await expect(first.locateWeather()).rejects.toThrow('允许定位');
    const reopened = await setup(first.values);
    await expect(reopened.locateWeather()).rejects.toThrow('允许定位');
    expect(reopened.getCurrentPosition).not.toHaveBeenCalled();
    reopened.getCurrentPosition.mockImplementation((success) => success({ coords: { latitude: 24.48, longitude: 118.09 } }));
    await reopened.locateWeather(true);
    expect(reopened.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(reopened.readWeatherCity()?.source).toBe('device');
  });
  it('does not overwrite a city chosen while a location request was pending', async () => {
    const service = await setup();
    const request = service.locateWeather();
    await Promise.resolve();
    service.saveWeatherCity({ name: '上海', source: 'manual', latitude: 31.23, longitude: 121.47 });
    service.getCurrentPosition.mock.calls[0][0]({ coords: { latitude: 24.48, longitude: 118.09 } });
    await request;
    expect(service.readWeatherCity()?.name).toBe('上海');
  });
  it('uses browser geolocation in extensions without requesting an unsupported optional permission', async () => {
    const service = await setup();
    const request = vi.fn().mockRejectedValue(new Error('not optional'));
    const contains = vi.fn().mockResolvedValue(false);
    vi.stubGlobal('chrome', { runtime: { id: 'test' }, permissions: { contains, request } });
    service.getCurrentPosition.mockImplementation((success) => success({ coords: { latitude: 24.48, longitude: 118.09 } }));
    await service.locateWeather(true);
    expect(request).not.toHaveBeenCalled();
    expect(contains).not.toHaveBeenCalled();
    expect(service.readWeatherCity()?.source).toBe('device');
  });
});

it('retries a failed provider with high accuracy before using network locality', async () => {
  const service = await setup();
  service.getCurrentPosition.mockImplementation((_success, failure) => failure({ code: 2 }));
  await service.locateWeather();
  expect(service.getCurrentPosition).toHaveBeenCalledTimes(2);
  expect(service.getCurrentPosition.mock.calls[1][2]).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });
  expect(service.readWeatherCity()?.name).toBe('厦门市（大致）');
  const url = vi.mocked(fetch).mock.calls[0][0] as URL;
  expect(url.searchParams.has('latitude')).toBe(false);
});
it('never sends a locality lookup when location permission is denied', async () => {
  const service = await setup();
  service.getCurrentPosition.mockImplementation((_success, failure) => failure({ code: 1 }));
  await expect(service.locateWeather()).rejects.toThrow('允许定位');
  expect(fetch).not.toHaveBeenCalled();
  service.resetWeatherLocationRetry();
  service.getCurrentPosition.mockImplementation((success) => success({ coords: { latitude: 24.48, longitude: 118.09 } }));
  await service.locateWeather();
  expect(service.readWeatherCity()?.name).toBe('厦门市');
});
it('keeps valid coordinates when name resolution fails', async () => {
  const service = await setup();
  vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
  service.getCurrentPosition.mockImplementation((success) => success({ coords: { latitude: 24.48, longitude: 118.09 } }));
  await service.locateWeather();
  expect(service.readWeatherCity()).toMatchObject({ name: '附近天气', latitude: 24.48, longitude: 118.09 });
});
it('rejects invalid network coordinates instead of loading weather for a false location', async () => {
  const service = await setup();
  vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ city: 'Invalid', latitude: 999, longitude: 118 }) } as Response);
  await expect(service.resolveWeatherLocality()).rejects.toThrow();
  expect(service.readWeatherCity()).toBeNull();
});

it('declares geolocation as required in the extension manifest', () => {
  expect(manifest.permissions).toContain('geolocation');
  expect((manifest as { optional_permissions?: string[] }).optional_permissions ?? []).not.toContain('geolocation');
});
