import { useQuery } from "@tanstack/react-query";
import api from "../lib/api";

export function useDocuments() {
  return useQuery({
    queryKey: ["documents"],
    queryFn: async () => (await api.get("/documents")).data,
    refetchInterval: (query) => {
      // Keep polling every 2s only while something is still processing — stops automatically
      // once every document is "ready" or "failed", so we're not hammering the API forever.
      const stillProcessing = query.state.data?.some((d) => !["ready", "failed"].includes(d.status));
      return stillProcessing ? 2000 : false;
    },
  });
}

export function useDocument(id) {
  return useQuery({
    queryKey: ["document", id],
    queryFn: async () => (await api.get(`/documents/${id}`)).data,
    enabled: !!id,
    refetchInterval: (query) => (["ready", "failed"].includes(query.state.data?.status) ? false : 2000),
  });
}
