import type { ITodoRepository } from "@invisible-assistant/domain/repositories";
import type { UpdateTodo, TodoBase } from "@invisible-assistant/domain/schemas";

export async function updateTodo(
  repository: ITodoRepository,
  id: string,
  userId: string,
  data: UpdateTodo,
): Promise<TodoBase | null> {
  return repository.update(id, userId, data);
}
