import {
  GraphQLError,
  Kind,
  type ValueNode,
} from "graphql";
import mercurius from "mercurius";
import type { FastifyInstance } from "fastify";
import type { InjectOptions } from "light-my-request";
import type { MercuriusContext } from "mercurius";

type GraphqlContext = MercuriusContext;

interface CategoryInput {
  name?: string;
  sortOrder?: number;
}

type ProductUpdateInput = Omit<ProductInput, "sectionId">;

interface ProductInput {
  sectionId?: string;
  name?: string;
  description?: string;
  category?: string;
  priceAmd?: number;
  imageUrl?: string;
  modelGlbPath?: string;
  sku?: string;
  barcode?: string;
  isInStock?: boolean;
  weightGrams?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  optionGroups?: {
    label: string;
    required?: boolean;
    minSelections?: number;
    maxSelections?: number;
    options: { label: string; priceAmd: number }[];
  }[];
}

const schemaSource = /* GraphQL */ `
  scalar JSON

  type Catalog {
    sections: [CatalogSection!]!
  }

  type CatalogSection {
    id: ID!
    name: String!
    sortOrder: Int!
    items: [CatalogItem!]!
  }

  type CatalogItem {
    id: ID!
    sectionId: ID!
    name: String!
    description: String!
    priceAmd: Int!
    available: Boolean!
    photoUrl: String
    optionGroups: [CatalogOptionGroup!]!
    spiceLevel: Int!
    updatedAt: String!
  }

  type CatalogOptionGroup {
    id: ID!
    label: String!
    required: Boolean!
    minSelections: Int!
    maxSelections: Int!
    options: [CatalogOption!]!
  }

  type CatalogOption {
    id: ID!
    label: String!
    priceAmd: Int!
  }

  enum MerchantOrderAction {
    ACCEPT
    PREPARING
    READY
  }

  input CategoryInput {
    name: String
    sortOrder: Int
  }

  input ProductOptionInput {
    label: String!
    priceAmd: Int!
  }

  input ProductOptionGroupInput {
    label: String!
    required: Boolean
    minSelections: Int
    maxSelections: Int
    options: [ProductOptionInput!]!
  }

  input ProductInput {
    sectionId: ID
    name: String
    description: String
    category: String
    priceAmd: Int
    imageUrl: String
    modelGlbPath: String
    sku: String
    barcode: String
    isInStock: Boolean
    weightGrams: Int
    lengthCm: Int
    widthCm: Int
    heightCm: Int
    optionGroups: [ProductOptionGroupInput!]
  }

  input ProductUpdateInput {
    name: String
    description: String
    category: String
    priceAmd: Int
    imageUrl: String
    modelGlbPath: String
    sku: String
    barcode: String
    isInStock: Boolean
    weightGrams: Int
    lengthCm: Int
    widthCm: Int
    heightCm: Int
    optionGroups: [ProductOptionGroupInput!]
  }

  type Query {
    myMerchantProfile: JSON!
    myMerchantDashboard: JSON!
    myCatalog: Catalog!
    myOrders: JSON!
    merchantCatalog(merchantId: ID!): JSON!
  }

  type Mutation {
    setAvailability(acceptsOrders: Boolean!): JSON!
    updateOrder(orderId: ID!, action: MerchantOrderAction!): JSON!
    createCategory(input: CategoryInput!): JSON!
    updateCategory(sectionId: ID!, input: CategoryInput!): JSON!
    deleteCategory(sectionId: ID!): Boolean!
    createProduct(input: ProductInput!): JSON!
    updateProduct(productId: ID!, input: ProductUpdateInput!): JSON!
    setProductAvailability(productId: ID!, available: Boolean!): JSON!
    deleteProduct(productId: ID!): Boolean!
  }
`;

function parseJsonLiteral(node: ValueNode): unknown {
  if (node.kind === Kind.STRING || node.kind === Kind.BOOLEAN) return node.value;
  if (node.kind === Kind.INT || node.kind === Kind.FLOAT) return Number(node.value);
  if (node.kind === Kind.NULL) return null;
  if (node.kind === Kind.LIST) return node.values.map(parseJsonLiteral);
  if (node.kind === Kind.OBJECT) {
    return Object.fromEntries(
      node.fields.map((field) => [field.name.value, parseJsonLiteral(field.value)]),
    );
  }
  throw new GraphQLError("Unsupported JSON literal.");
}

const jsonScalar = {
  serialize: (value: unknown) => value,
  parseValue: (value: unknown) => value,
  parseLiteral: parseJsonLiteral,
};

async function merchantApi(
  app: FastifyInstance,
  context: GraphqlContext,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  payload?: object,
) {
  const authorization = context.reply.request.headers.authorization;
  const options: InjectOptions = {
    method,
    url: `/v1/merchants${path}`,
    headers: authorization ? { authorization } : {},
    ...(payload === undefined ? {} : { payload }),
  };
  const response = await app.inject(options);
  if (response.statusCode < 200 || response.statusCode >= 300) {
    let body: { error?: { code?: string; message?: string } } | undefined;
    try {
      body = response.json();
    } catch {
      body = undefined;
    }
    throw new GraphQLError(
      body?.error?.message ?? "Merchant API request failed.",
      {
        extensions: {
          code: body?.error?.code ?? "MERCHANT_API_ERROR",
          httpStatus: response.statusCode,
        },
      },
    );
  }
  if (response.statusCode === 204 || !response.payload) return null;
  return response.json();
}

function profileId(profileResponse: unknown): string {
  if (
    typeof profileResponse !== "object" ||
    profileResponse === null ||
    !("merchant" in profileResponse) ||
    typeof profileResponse.merchant !== "object" ||
    profileResponse.merchant === null ||
    !("id" in profileResponse.merchant) ||
    typeof profileResponse.merchant.id !== "string"
  ) {
    throw new GraphQLError("Merchant profile response did not include a valid ID.");
  }
  return profileResponse.merchant.id;
}

export async function merchantGraphqlRoutes(app: FastifyInstance): Promise<void> {
  mercurius(app, {
    path: "/graphql",
    schema: schemaSource,
    graphiql: false,
    queryDepth: 8,
    allowBatchedQueries: false,
    context: async (request) => {
      await app.authenticate(request);
      return {};
    },
    resolvers: {
      JSON: jsonScalar,
      Query: {
        myMerchantProfile: (_root: unknown, _args: unknown, context: GraphqlContext) =>
          merchantApi(app, context, "GET", "/me"),
        myMerchantDashboard: (_root: unknown, _args: unknown, context: GraphqlContext) =>
          merchantApi(app, context, "GET", "/me/dashboard"),
        myCatalog: (_root: unknown, _args: unknown, context: GraphqlContext) =>
          merchantApi(app, context, "GET", "/me/catalog"),
        myOrders: (_root: unknown, _args: unknown, context: GraphqlContext) =>
          merchantApi(app, context, "GET", "/orders"),
        merchantCatalog: (
          _root: unknown,
          args: { merchantId: string },
          context: GraphqlContext,
        ) => merchantApi(app, context, "GET", `/${encodeURIComponent(args.merchantId)}/catalog`),
      },
      Mutation: {
        setAvailability: (
          _root: unknown,
          args: { acceptsOrders: boolean },
          context: GraphqlContext,
        ) => merchantApi(app, context, "PATCH", "/me/availability", args),
        updateOrder: (
          _root: unknown,
          args: { orderId: string; action: "ACCEPT" | "PREPARING" | "READY" },
          context: GraphqlContext,
        ) => merchantApi(
          app,
          context,
          "POST",
          `/me/orders/${encodeURIComponent(args.orderId)}/${args.action.toLowerCase()}`,
        ),
        createCategory: (
          _root: unknown,
          args: { input: CategoryInput },
          context: GraphqlContext,
        ) => merchantApi(app, context, "POST", "/me/categories", args.input),
        updateCategory: async (
          _root: unknown,
          args: { sectionId: string; input: CategoryInput },
          context: GraphqlContext,
        ) => {
          const merchantId = profileId(await merchantApi(app, context, "GET", "/me"));
          return merchantApi(
            app,
            context,
            "PATCH",
            `/${encodeURIComponent(merchantId)}/categories/${encodeURIComponent(args.sectionId)}`,
            args.input,
          );
        },
        deleteCategory: async (
          _root: unknown,
          args: { sectionId: string },
          context: GraphqlContext,
        ) => {
          const merchantId = profileId(await merchantApi(app, context, "GET", "/me"));
          await merchantApi(
            app,
            context,
            "DELETE",
            `/${encodeURIComponent(merchantId)}/categories/${encodeURIComponent(args.sectionId)}`,
          );
          return true;
        },
        createProduct: (
          _root: unknown,
          args: { input: ProductInput },
          context: GraphqlContext,
        ) => merchantApi(app, context, "POST", "/me/products", args.input),
        updateProduct: (
          _root: unknown,
          args: { productId: string; input: ProductUpdateInput },
          context: GraphqlContext,
        ) => merchantApi(
          app,
          context,
          "PATCH",
          `/me/products/${encodeURIComponent(args.productId)}`,
          args.input,
        ),
        setProductAvailability: (
          _root: unknown,
          args: { productId: string; available: boolean },
          context: GraphqlContext,
        ) => merchantApi(
          app,
          context,
          "PATCH",
          `/me/products/${encodeURIComponent(args.productId)}/availability`,
          { available: args.available },
        ),
        deleteProduct: async (
          _root: unknown,
          args: { productId: string },
          context: GraphqlContext,
        ) => {
          const merchantId = profileId(await merchantApi(app, context, "GET", "/me"));
          await merchantApi(
            app,
            context,
            "DELETE",
            `/${encodeURIComponent(merchantId)}/products/${encodeURIComponent(args.productId)}`,
          );
          return true;
        },
      },
    },
  });
}
