import { TestBed } from '@angular/core/testing';
import { Storage } from '@ionic/storage-angular';
import { createSpyObj } from '../../../testing/spy-obj';
import { StorageService } from './storage.service';

describe('StorageService', () => {
  let service: StorageService;
  let storageMock: Record<'create' | 'set' | 'get' | 'remove' | 'clear', jest.Mock>;

  beforeEach(() => {
    const storage = createSpyObj<Storage>('Storage', [
      'create',
      'set',
      'get',
      'remove',
      'clear',
    ]);

    TestBed.configureTestingModule({
      providers: [StorageService, { provide: Storage, useValue: storage }],
    });

    service = TestBed.inject(StorageService);
    storageMock = TestBed.inject(Storage) as unknown as typeof storageMock;
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('init', () => {
    it('should call storage.create', async () => {
      storageMock.create.mockReturnValue(Promise.resolve());

      await service.init();

      expect(storageMock.create).toHaveBeenCalled();
    });

    it('should not call create twice', async () => {
      storageMock.create.mockReturnValue(Promise.resolve());

      await service.init();
      await service.init();

      expect(storageMock.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('set', () => {
    it('should store value as JSON', async () => {
      storageMock.create.mockReturnValue(Promise.resolve());
      storageMock.set.mockReturnValue(Promise.resolve());

      await service.init();
      await service.set('test-key', { data: 'test-value' });

      expect(storageMock.set).toHaveBeenCalledWith(
        'test-key',
        JSON.stringify({ data: 'test-value' })
      );
    });

    it('should throw error if not initialized', async () => {
      await expect(service.set('test-key', { data: 'test' })).rejects.toThrow('not initialized');
    });
  });

  describe('get', () => {
    it('should return parsed value from storage', async () => {
      const testData = { data: 'test-value' };
      storageMock.create.mockReturnValue(Promise.resolve());
      storageMock.get.mockReturnValue(Promise.resolve(JSON.stringify(testData)));

      await service.init();
      const result = await service.get('test-key');

      expect(result).toEqual(testData);
    });

    it('should return null if key not found', async () => {
      storageMock.create.mockReturnValue(Promise.resolve());
      storageMock.get.mockReturnValue(Promise.resolve(null));

      await service.init();
      const result = await service.get('nonexistent-key');

      expect(result).toBeNull();
    });

    it('should handle malformed JSON gracefully', async () => {
      storageMock.create.mockReturnValue(Promise.resolve());
      storageMock.get.mockReturnValue(Promise.resolve('invalid json'));

      await service.init();
      const result = await service.get('test-key');

      expect(result).toBeNull();
    });

    it('should throw error if not initialized', async () => {
      await expect(service.get('test-key')).rejects.toThrow('not initialized');
    });
  });

  describe('remove', () => {
    it('should remove item from storage', async () => {
      storageMock.create.mockReturnValue(Promise.resolve());
      storageMock.remove.mockReturnValue(Promise.resolve());

      await service.init();
      await service.remove('test-key');

      expect(storageMock.remove).toHaveBeenCalledWith('test-key');
    });

    it('should throw error if not initialized', async () => {
      await expect(service.remove('test-key')).rejects.toThrow('not initialized');
    });
  });

  describe('clear', () => {
    it('should clear all storage', async () => {
      storageMock.create.mockReturnValue(Promise.resolve());
      storageMock.clear.mockReturnValue(Promise.resolve());

      await service.init();
      await service.clear();

      expect(storageMock.clear).toHaveBeenCalled();
    });

    it('should throw error if not initialized', async () => {
      await expect(service.clear()).rejects.toThrow('not initialized');
    });
  });
});
