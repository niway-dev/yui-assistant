import type { statfs } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  checkDiskSpace,
  DISK_SPACE_MIN_MARGIN_BYTES,
  downloadMargin,
  requiredDiskSpaceBytes,
} from "./disk-space";

const GIB = 1024 ** 3;

describe("downloadMargin", () => {
  it("uses the 1 GiB floor for a model whose 10% is smaller than that", () => {
    // 5 GiB * 10% = 0.5 GiB, below the 1 GiB floor.
    expect(downloadMargin(5 * GIB)).toBe(DISK_SPACE_MIN_MARGIN_BYTES);
  });

  it("uses 10% of the download once that exceeds the 1 GiB floor", () => {
    // 20 GiB * 10% = 2 GiB, above the 1 GiB floor.
    expect(downloadMargin(20 * GIB)).toBe(2 * GIB);
  });

  it("sits exactly on the boundary where the two rules cross", () => {
    // 10 GiB * 10% = 1 GiB, exactly the floor — either rule gives the same answer.
    expect(downloadMargin(10 * GIB)).toBe(1 * GIB);
  });
});

describe("requiredDiskSpaceBytes", () => {
  it("is the full download plus margin when nothing has been fetched yet", () => {
    expect(requiredDiskSpaceBytes(5 * GIB, 0)).toBe(5 * GIB - 0 + DISK_SPACE_MIN_MARGIN_BYTES);
  });

  it("subtracts an existing partial's bytes from what's still required", () => {
    const totalBytes = 5 * GIB;
    const existingPartialBytes = 3 * GIB;
    expect(requiredDiskSpaceBytes(totalBytes, existingPartialBytes)).toBe(
      totalBytes - existingPartialBytes + downloadMargin(totalBytes),
    );
  });

  it("never goes negative when a stray partial is already the full size or larger", () => {
    // Only the margin remains once the "remaining" half is floored at zero —
    // a corrupt/oversized partial must never make a download's requirement
    // appear negative.
    expect(requiredDiskSpaceBytes(5 * GIB, 6 * GIB)).toBe(downloadMargin(5 * GIB));
  });
});

describe("checkDiskSpace", () => {
  function fakeStatfs(bavail: number, bsize: number): typeof statfs {
    return (async () => ({ bavail, bsize })) as unknown as typeof statfs;
  }

  it("fits exactly when free space equals the requirement, to the byte", async () => {
    const totalBytes = 5 * GIB;
    const required = requiredDiskSpaceBytes(totalBytes, 0);
    const result = await checkDiskSpace({
      totalBytes,
      existingPartialBytes: 0,
      volumePath: "/fake",
      statfsImpl: fakeStatfs(required / 4096, 4096),
    });
    expect(result.requiredBytes).toBe(required);
    expect(result.freeBytes).toBe(required);
    expect(result.fits).toBe(true);
  });

  it("refuses when free space is one byte short of the requirement", async () => {
    const totalBytes = 5 * GIB;
    const required = requiredDiskSpaceBytes(totalBytes, 0);
    const bsize = 4096;
    const bavail = Math.floor((required - 1) / bsize);
    const result = await checkDiskSpace({
      totalBytes,
      existingPartialBytes: 0,
      volumePath: "/fake",
      statfsImpl: fakeStatfs(bavail, bsize),
    });
    expect(result.freeBytes).toBeLessThan(result.requiredBytes);
    expect(result.fits).toBe(false);
  });

  it("accounts for an existing partial, needing far less free space to fit", async () => {
    const totalBytes = 6 * GIB;
    const existingPartialBytes = 5 * GIB;
    const bsize = 4096;
    // Only ~1 GiB remains plus margin — comfortably less than the full 6 GiB.
    const bavail = Math.ceil((2 * GIB) / bsize);
    const result = await checkDiskSpace({
      totalBytes,
      existingPartialBytes,
      volumePath: "/fake",
      statfsImpl: fakeStatfs(bavail, bsize),
    });
    expect(result.requiredBytes).toBe(requiredDiskSpaceBytes(totalBytes, existingPartialBytes));
    expect(result.fits).toBe(true);
  });

  it("reports not enough space plainly when free space is far below the requirement", async () => {
    const totalBytes = 6 * GIB;
    const result = await checkDiskSpace({
      totalBytes,
      existingPartialBytes: 0,
      volumePath: "/fake",
      statfsImpl: fakeStatfs(Math.floor((1 * GIB) / 4096), 4096),
    });
    expect(result.fits).toBe(false);
    expect(result.freeBytes).toBeLessThan(result.requiredBytes);
  });
});
