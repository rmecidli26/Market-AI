import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { Category } from '../api/types';

export function useCategories() {
  const [cats, setCats] = useState<Category[]>([]);
  useEffect(() => {
    api.get<Category[]>('/api/catalog/categories').then(setCats).catch(() => setCats([]));
  }, []);
  return cats;
}
