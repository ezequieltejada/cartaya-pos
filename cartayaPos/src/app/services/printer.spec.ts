import { fakeAsync, flushMicrotasks, TestBed, tick } from '@angular/core/testing';
import type { App } from '@capacitor/app';
import type { CapacitorThermalPrinter } from 'capacitor-thermal-printer';

import { createSpyObj, SpyObj } from '../../testing/spy-obj';
import { CAPACITOR_APP } from '../core/tokens/capacitor-app.token';
import { Printer, PRINTER_SUPPORTED, THERMAL_PRINTER } from './printer';

describe('Printer', () => {
  let service: Printer;
  let thermal: SpyObj<typeof CapacitorThermalPrinter>;
  let capApp: SpyObj<typeof App>;
  let addListenerSpy: jest.Mock;
  let appAddListenerSpy: jest.Mock;
  let builder: {
    align: jest.Mock;
    text: jest.Mock;
    qr: jest.Mock;
    cutPaper: jest.Mock;
    write: jest.Mock;
  };
  const eventHandlers = new Map<string, (payload?: unknown) => void>();
  const appEventHandlers = new Map<string, (payload?: unknown) => void>();
  const ensureNativeLifecycleReady = async (): Promise<void> => {
    await (service as unknown as { ensureNativeLifecycleReady: () => Promise<void> }).ensureNativeLifecycleReady();
  };

  beforeEach(async () => {
    localStorage.clear();
    thermal = createSpyObj('CapacitorThermalPrinter', [
      'addListener', 'isConnected', 'connect', 'begin', 'disconnect', 'startScan', 'stopScan',
    ]);
    capApp = createSpyObj('App', ['addListener']);
    eventHandlers.clear();
    appEventHandlers.clear();

    addListenerSpy = thermal.addListener.mockImplementation((async (eventName: string, handler: unknown) => {
      eventHandlers.set(eventName, handler as (payload?: unknown) => void);
      return {
        remove: jest.fn().mockName(`remove-${eventName}`),
      } as never;
    }) as never) as unknown as jest.Mock;

    appAddListenerSpy = capApp.addListener.mockImplementation((async (eventName: string, handler: unknown) => {
      appEventHandlers.set(eventName, handler as (payload?: unknown) => void);
      return {
        remove: jest.fn().mockName(`remove-app-${eventName}`),
      } as never;
    }) as never) as unknown as jest.Mock;

    TestBed.configureTestingModule({
      providers: [
        { provide: THERMAL_PRINTER, useValue: thermal },
        { provide: CAPACITOR_APP, useValue: capApp },
        { provide: PRINTER_SUPPORTED, useValue: true },
      ],
    });
    service = TestBed.inject(Printer);

    builder = {
      align: jest.fn().mockName('align'),
      text: jest.fn().mockName('text'),
      qr: jest.fn().mockName('qr'),
      cutPaper: jest.fn().mockName('cutPaper'),
      write: jest.fn().mockName('write').mockResolvedValue(undefined),
    };

    builder.align.mockImplementation(() => builder);
    builder.text.mockImplementation(() => builder);
    builder.qr.mockImplementation(() => builder);
    builder.cutPaper.mockImplementation(() => builder);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should not register native listeners on creation', () => {
    expect(addListenerSpy).not.toHaveBeenCalled();
    expect(appAddListenerSpy).not.toHaveBeenCalled();
  });

  it('should register native listeners on first printer interaction', async () => {
    service.selectedPrinter = {
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    };
    service.selectedAddress = service.selectedPrinter.address;
    service.isConnected = true;

    thermal.isConnected.mockResolvedValue(true);
    thermal.begin.mockReturnValue(builder as never);

    await service.printReceipt('test receipt');

    expect(addListenerSpy.mock.calls.map(([eventName]) => eventName)).toEqual(['connected', 'disconnected']);
    expect(appAddListenerSpy).toHaveBeenCalledWith('appStateChange', expect.any(Function));
  });

  it('should reuse the current connection when printing a receipt', async () => {
    service.selectedPrinter = {
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    };
    service.selectedAddress = service.selectedPrinter.address;
    service.isConnected = true;

    thermal.isConnected.mockResolvedValue(true);
    const connectSpy = thermal.connect.mockResolvedValue(service.selectedPrinter);
    thermal.begin.mockReturnValue(builder as never);

    await service.printReceipt('test receipt');

    expect(connectSpy).not.toHaveBeenCalled();
    expect(builder.text).toHaveBeenCalledWith('test receipt');
    expect(builder.write).toHaveBeenCalled();
  });

  it('should throw a descriptive error when the native connect returns null', async () => {
    service.selectedPrinter = {
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    };
    service.selectedAddress = service.selectedPrinter.address;

    thermal.connect.mockResolvedValue(null);
    jest.spyOn(service, 'ensureBluetoothPermissions').mockResolvedValue(true);

    await expect(service.printReceipt('test receipt')).rejects.toThrow(
      /Failed to connect to printer "Kitchen Printer" \(AA:BB:CC:DD:EE:FF\)/
    );
    expect(service.connectionError).toContain('Failed to connect to printer');
  });

  it('should report connected status when a selected printer is connected', () => {
    service.selectedPrinter = {
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    };
    service.isConnected = true;
    service.printerAvailable.set(true);

    expect(service.status()).toBe('connected');
  });

  it('should report found-not-connected status when a printer is selected but disconnected', () => {
    service.selectedPrinter = {
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    };
    service.isConnected = false;
    service.printerAvailable.set(true);

    expect(service.status()).toBe('found-not-connected');
  });

  it('should report not-found status when no printer is selected', () => {
    service.selectedPrinter = null;
    service.isConnected = false;
    service.printerAvailable.set(true);

    expect(service.status()).toBe('not-found');
  });

  it('should report not-found status when the selected printer becomes unavailable', () => {
    service.selectedPrinter = {
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    };
    service.isConnected = true;
    service.printerAvailable.set(false);

    expect(service.status()).toBe('not-found');
  });

  it('should restore a persisted printer as found-not-connected status', () => {
    localStorage.setItem('selected_printer', JSON.stringify({
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    }));

    service.loadPersistedPrinter();

    expect(service.selectedPrinter).toEqual({
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    });
    expect(service.status()).toBe('found-not-connected');
  });

  it('should update status when the native connected event fires', async () => {
    await ensureNativeLifecycleReady();
    const device = {
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    };

    eventHandlers.get('connected')?.(device);

    expect(service.selectedPrinter).toEqual(device);
    expect(service.selectedAddress).toBe(device.address);
    expect(service.isConnected).toBe(true);
    expect(service.printerAvailable()).toBe(true);
    expect(service.status()).toBe('connected');
  });

  it('should keep the selected printer and report found-not-connected when the native disconnected event fires', async () => {
    await ensureNativeLifecycleReady();
    service.selectedPrinter = {
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    };
    service.selectedAddress = service.selectedPrinter.address;
    service.isConnected = true;
    service.printerAvailable.set(true);
    service.connectionError = 'Previous error';

    eventHandlers.get('disconnected')?.();

    expect(service.selectedPrinter).toEqual({
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    });
    expect(service.selectedAddress).toBe('AA:BB:CC:DD:EE:FF');
    expect(service.isConnected).toBe(false);
    expect(service.printerAvailable()).toBe(true);
    expect(service.connectionError).toBeNull();
    expect(service.status()).toBe('found-not-connected');
  });

  it('should mark the printer as disconnected when the status poll detects a dropped connection', fakeAsync(() => {
    service.selectedPrinter = {
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    };
    service.selectedAddress = service.selectedPrinter.address;

    thermal.isConnected.mockResolvedValue(false);

    service.isConnected = true;
    tick(2000);
    flushMicrotasks();

    expect(service.isConnected).toBe(false);
    expect(service.status()).toBe('found-not-connected');
  }));

  it('should refresh connection status when the app resumes', fakeAsync(() => {
    void ensureNativeLifecycleReady();
    flushMicrotasks();

    service.selectedPrinter = {
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Kitchen Printer',
    };
    service.selectedAddress = service.selectedPrinter.address;
    service.isConnected = true;

    thermal.isConnected.mockResolvedValue(false);

    appEventHandlers.get('appStateChange')?.({ isActive: true });
    flushMicrotasks();

    expect(service.isConnected).toBe(false);
    expect(service.status()).toBe('found-not-connected');
  }));

  describe('on a platform without the printer plugin (web)', () => {
    beforeEach(() => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: THERMAL_PRINTER, useValue: thermal },
          { provide: CAPACITOR_APP, useValue: capApp },
          { provide: PRINTER_SUPPORTED, useValue: false },
        ],
      });
      service = TestBed.inject(Printer);
      addListenerSpy.mockClear();
      appAddListenerSpy.mockClear();
    });

    it('reports printing as unsupported', () => {
      expect(service.supported).toBe(false);
    });

    it('does not register listeners or scan', async () => {
      await service.scanForPrinters();

      expect(addListenerSpy).not.toHaveBeenCalled();
      expect(appAddListenerSpy).not.toHaveBeenCalled();
      expect(thermal.startScan).not.toHaveBeenCalled();
      expect(service.isScanning).toBe(false);
    });

    it('does not call the plugin on connect, disconnect or print', async () => {
      service.selectPrinter('AA:BB');
      expect(await service.connectByAddress('AA:BB')).toBe(false);
      expect(service.connectionError).toBeTruthy();
      await service.disconnect();
      await service.printSample();
      const printSpy = jest.spyOn(window, 'print').mockImplementation(() => undefined);
      await service.printReceipt('x');
      expect(service.usesBrowserPrint).toBe(true);
      expect(printSpy).toHaveBeenCalledTimes(1);
      printSpy.mockRestore();

      expect(thermal.connect).not.toHaveBeenCalled();
      expect(thermal.disconnect).not.toHaveBeenCalled();
      expect(thermal.begin).not.toHaveBeenCalled();
      expect(addListenerSpy).not.toHaveBeenCalled();
    });
  });
});
