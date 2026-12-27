import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

/** "12 de setembro", com o ano só quando não é o atual. */
export function dayLabel(date: Date, today: Date = new Date()): string {
  const pattern =
    date.getFullYear() === today.getFullYear() ? "d 'de' MMMM" : "d 'de' MMMM 'de' yyyy";
  return format(date, pattern, { locale: ptBR });
}

/** "1 nova", "3 novas". */
export function plural(total: number, one: string, many: string): string {
  return `${total} ${total === 1 ? one : many}`;
}
