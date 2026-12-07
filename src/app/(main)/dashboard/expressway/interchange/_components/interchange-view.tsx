"use client";

import { Network, Table2 } from "lucide-react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { InterchangeRelationView } from "./interchange-relation-view";
import { InterchangeTable } from "./interchange-table";

export function InterchangeView() {
  return (
    <Tabs defaultValue="relation">
      <TabsList>
        <TabsTrigger value="relation">
          <Network />
          关联关系
        </TabsTrigger>
        <TabsTrigger value="table">
          <Table2 />
          分组表格
        </TabsTrigger>
      </TabsList>
      <TabsContent value="relation">
        <InterchangeRelationView />
      </TabsContent>
      <TabsContent value="table">
        <InterchangeTable />
      </TabsContent>
    </Tabs>
  );
}
