import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { adminStatus } from "@/lib/admin.functions";

/** Platform-console status. Only the single platform owner is an admin. */
export const useIsAdmin = () => {
  const status = useServerFn(adminStatus);
  const q = useQuery({
    queryKey: ["admin", "status"],
    queryFn: () => status(),
    staleTime: 60_000,
    retry: false,
  });
  const isPlatformOwner = q.data?.isPlatformOwner === true;
  return { isAdmin: isPlatformOwner, isPlatformOwner, loading: q.isLoading };
};
