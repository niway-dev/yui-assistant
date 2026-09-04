import type { ITodoRepository } from "@invisible-assistant/domain/repositories";
import type { TodoBase } from "@invisible-assistant/domain/schemas";

export async function getTodo(
  repository: ITodoRepository,
  id: string,
  userId: string,
): Promise<TodoBase | null> {
  return repository.findById(id, userId);
}
