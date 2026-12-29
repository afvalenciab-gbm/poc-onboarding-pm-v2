import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getSession, login, logout } from '../api/session';

export const sessionKeys = { current: ['session'] as const };

export function useSession() {
  return useQuery({
    queryKey: sessionKeys.current,
    queryFn: ({ signal }) => getSession(signal),
    retry: false,
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: login,
    onSuccess: async (advisor) => {
      await queryClient.cancelQueries({ queryKey: sessionKeys.current });
      queryClient.removeQueries({ queryKey: ['tickets'] });
      queryClient.setQueryData(sessionKeys.current, advisor);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: logout,
    onSuccess: async () => {
      await queryClient.cancelQueries();
      queryClient.removeQueries({ queryKey: ['tickets'] });
      queryClient.setQueryData(sessionKeys.current, null);
    },
  });
}
