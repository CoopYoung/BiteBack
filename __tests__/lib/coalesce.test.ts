import { coalesceAsync } from '@/lib/coalesce';

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

describe('coalesceAsync', () => {
  it('runs one call on its own', async () => {
    const task = jest.fn().mockResolvedValue(undefined);
    const run = coalesceAsync(task);

    run();
    await flush();

    expect(task).toHaveBeenCalledTimes(1);
  });

  it('collapses calls during an in-flight task into one trailing run', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const task = jest.fn(() => gate);
    const run = coalesceAsync(task);

    run();
    run();
    run();
    await flush();
    expect(task).toHaveBeenCalledTimes(1);

    release();
    await flush();
    expect(task).toHaveBeenCalledTimes(2);

    await flush();
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('runs a later call after the previous task has settled', async () => {
    const task = jest.fn().mockResolvedValue(undefined);
    const run = coalesceAsync(task);

    run();
    await flush();
    run();
    await flush();

    expect(task).toHaveBeenCalledTimes(2);
  });

  it('still trails once after the in-flight task fails', async () => {
    const task = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined);
    const run = coalesceAsync(task);

    run();
    run();
    await flush();

    expect(task).toHaveBeenCalledTimes(2);
  });
});
