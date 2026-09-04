import type { ITodoRepository } from "@invisible-assistant/domain/repositories";
import type { CreateTodo, TodoBase } from "@invisible-assistant/domain/schemas";

export async function createTodo(
  repository: ITodoRepository,
  data: CreateTodo,
  userId: string,
): Promise<TodoBase> {
  return repository.create({ ...data, userId });
}
