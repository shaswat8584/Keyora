const validate = (schema) => {
  return async (req, res, next) => {
    const validatedData = await schema.parseAsync(req.body);

    req.body = validatedData;

    next();
  };
};

export default validate;
