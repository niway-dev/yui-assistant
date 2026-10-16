import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { accountClient } from "./api";
import type { Account, AccountPlan, Device, PlanKind } from "./types";

export const accountKeys = {
  account: ["account"] as const,
  devices: ["devices"] as const,
};

export function useAccount() {
  return useQuery({
    queryKey: accountKeys.account,
    queryFn: () => accountClient.account.get(),
  });
}

export function useDevices() {
  return useQuery({
    queryKey: accountKeys.devices,
    queryFn: () => accountClient.devices.list(),
  });
}

function usePlanMutation<V>(mutationFn: (variables: V) => Promise<AccountPlan>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (plan) => {
      queryClient.setQueryData<Account>(accountKeys.account, (old) =>
        old ? { ...old, plan } : old,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: accountKeys.account }),
  });
}

export function useSelectPlan() {
  return usePlanMutation((input: { kind: PlanKind }) => accountClient.account.selectPlan(input));
}

export function useCancelPlan() {
  return usePlanMutation((_: void) => accountClient.account.cancelPlan());
}

/** Signs a Mac out of its activation, freeing the seat. Optimistic. */
export function useRevokeDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string }) => accountClient.devices.revoke(input),
    onMutate: async ({ id }) => {
      await queryClient.cancelQueries({ queryKey: accountKeys.devices });
      const previousDevices = queryClient.getQueryData<Device[]>(accountKeys.devices);
      const previousAccount = queryClient.getQueryData<Account>(accountKeys.account);
      queryClient.setQueryData<Device[]>(accountKeys.devices, (old) =>
        old?.filter((device) => device.id !== id),
      );
      queryClient.setQueryData<Account>(accountKeys.account, (old) =>
        old ? { ...old, seats: { ...old.seats, used: Math.max(0, old.seats.used - 1) } } : old,
      );
      return { previousDevices, previousAccount };
    },
    onError: (_error, _input, context) => {
      queryClient.setQueryData(accountKeys.devices, context?.previousDevices);
      queryClient.setQueryData(accountKeys.account, context?.previousAccount);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: accountKeys.devices });
      queryClient.invalidateQueries({ queryKey: accountKeys.account });
    },
  });
}
