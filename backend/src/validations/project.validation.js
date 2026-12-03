import Joi from "joi";
import { body, objectId, params } from "./common.validation.js";

const fields = {
  projectName: Joi.string().trim().min(1).max(120).optional(),
  description: Joi.string().trim().max(2_000).allow("").optional(),
  thoughtSpaces: Joi.array().max(500).optional(),
  taskList: Joi.array().max(500).optional(),
  useTasks: Joi.boolean().optional(),
  useIdeas: Joi.boolean().optional(),
};

export class ProjectValidation {
  static schemas = {
  projectCreate: body(
    Joi.object({
      projectName: fields.projectName,
      name: fields.projectName,
      project_name: fields.projectName,
      description: fields.description,
      thoughtSpaces: fields.thoughtSpaces,
      taskList: fields.taskList,
      useTasks: fields.useTasks,
      useIdeas: fields.useIdeas,
    })
      .or("projectName", "name", "project_name")
      .unknown(false),
  ),
  projectUpdate: body(Joi.object(fields).min(1).unknown(false)),
  projectId: params({ projectId: objectId }),
  };
}
