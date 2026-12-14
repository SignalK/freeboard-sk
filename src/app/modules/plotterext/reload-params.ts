import { Type } from 'typebox';

export const ReloadParams = Type.Object({
  hard: Type.Optional(Type.Boolean())
});
