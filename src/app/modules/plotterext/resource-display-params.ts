import { Type } from 'typebox';

// Field shapes only. Which fields may combine, and each condition's grammar,
// are checked by the handler (see resource-display-methods.ts).
export const DisplayParams = Type.Object({
  type: Type.String({ minLength: 1 }),
  ids: Type.Optional(
    Type.Array(Type.String({ minLength: 1 }), { minItems: 1 })
  ),
  match: Type.Optional(Type.Array(Type.Unknown(), { minItems: 1 })),
  all: Type.Optional(Type.Literal(true)),
  exclusive: Type.Optional(Type.Boolean())
});
